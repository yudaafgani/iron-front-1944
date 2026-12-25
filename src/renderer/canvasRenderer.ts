import { TERRAIN_DATA } from '../data/terrain';
import { getVeterancyLevel } from '../engine/combat';
import { GameEngine } from '../engine/gameEngine';
import { HEX_SIZE, hexKey, hexToPixel, pixelToHex } from '../engine/hexMath';
import { isHexVisibleToPlayer } from '../engine/supplyAndFog';
import type { HexCoord, HexTile, Unit, UnitType } from '../types/game';

interface FloatingEffect {
  type: 'explosion' | 'tracer' | 'text' | 'capture';
  x: number;
  y: number;
  fromX?: number;
  fromY?: number;
  text?: string;
  color: string;
  age: number;
  maxAge: number;
}

export class CanvasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private minimap: HTMLCanvasElement | null = null;
  private engine: GameEngine;

  public camX = 40;
  public camY = 30;
  public zoom = 1.0;
  public hoverHex: HexCoord | null = null;

  private effects: FloatingEffect[] = [];

  constructor(canvas: HTMLCanvasElement, engine: GameEngine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.engine = engine;
  }

  public setMinimap(minimap: HTMLCanvasElement) {
    this.minimap = minimap;
  }

  public addVisualEvent(event: {
    type: 'explosion' | 'tracer' | 'text' | 'capture';
    q: number;
    r: number;
    fromQ?: number;
    fromR?: number;
    text?: string;
    color?: string;
  }) {
    const p = hexToPixel(event.q, event.r, HEX_SIZE);
    const fromP =
      event.fromQ !== undefined && event.fromR !== undefined
        ? hexToPixel(event.fromQ, event.fromR, HEX_SIZE)
        : undefined;
    this.effects.push({
      type: event.type,
      x: p.x,
      y: p.y,
      fromX: fromP?.x,
      fromY: fromP?.y,
      text: event.text,
      color: event.color || '#ffffff',
      age: 0,
      maxAge: event.type === 'tracer' ? 20 : 48,
    });
  }

  public screenToHex(clientX: number, clientY: number): HexCoord {
    const rect = this.canvas.getBoundingClientRect();
    const sx = (clientX - rect.left - this.camX) / this.zoom;
    const sy = (clientY - rect.top - this.camY) / this.zoom;
    return pixelToHex(sx, sy, HEX_SIZE);
  }

  public centerOnMap() {
    const mapW = Math.sqrt(3) * HEX_SIZE * (this.engine.state.width + 0.5);
    const mapH = 1.5 * HEX_SIZE * this.engine.state.height + HEX_SIZE;
    this.camX = Math.max(20, (this.canvas.width - mapW * this.zoom) / 2);
    this.camY = Math.max(20, (this.canvas.height - mapH * this.zoom) / 2);
  }

  public render() {
    const ctx = this.ctx;
    const state = this.engine.state;
    const W = this.canvas.width;
    const H = this.canvas.height;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#181b18';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(this.camX, this.camY);
    ctx.scale(this.zoom, this.zoom);

    const reachable = this.engine.getReachableForSelected();
    const attackables = this.engine.getAttackablesForSelected();
    const attackSet = new Set(attackables.map((c) => hexKey(c.q, c.r)));

    // 1. Draw Hex Tiles
    for (const tile of state.tiles) {
      const { x, y } = hexToPixel(tile.q, tile.r, HEX_SIZE);
      const explored =
        !state.enableFogOfWar ||
        (state.playerFaction === 'allies' ? tile.exploredAllies : tile.exploredAxis);
      const visible = isHexVisibleToPlayer(state, tile);

      this.drawHexTile(ctx, tile, x, y, explored, visible);

      // Supply overlay
      if (state.showSupplyOverlay && explored && tile.terrain !== 'sea') {
        const sup = state.playerFaction === 'allies' ? tile.supplyAllies : tile.supplyAxis;
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 1);
        if (sup === 'supplied') ctx.fillStyle = 'rgba(76, 175, 80, 0.28)';
        else if (sup === 'low') ctx.fillStyle = 'rgba(255, 193, 7, 0.30)';
        else ctx.fillStyle = 'rgba(244, 67, 54, 0.32)';
        ctx.fill();
        ctx.restore();
      }

      // Reachable highlight
      const rKey = hexKey(tile.q, tile.r);
      if (reachable.has(rKey) && (tile.q !== this.engine.getSelectedUnit()?.q || tile.r !== this.engine.getSelectedUnit()?.r)) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 3);
        ctx.fillStyle = 'rgba(77, 208, 225, 0.20)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(77, 208, 225, 0.75)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Attackable highlight
      if (attackSet.has(rKey)) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 3);
        ctx.fillStyle = 'rgba(239, 83, 80, 0.26)';
        ctx.fill();
        ctx.strokeStyle = '#ff5252';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
      }

      // Selected Hex
      if (state.selectedHex && state.selectedHex.q === tile.q && state.selectedHex.r === tile.r) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 2);
        ctx.strokeStyle = '#ffd54f';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      } else if (this.hoverHex && this.hoverHex.q === tile.q && this.hoverHex.r === tile.r) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Draw Units
    for (const unit of state.units) {
      if (unit.hp <= 0) continue;
      if (unit.faction !== state.playerFaction && !isHexVisibleToPlayer(state, unit)) {
        continue;
      }
      const { x, y } = hexToPixel(unit.q, unit.r, HEX_SIZE);
      const isSelected = state.selectedUnitId === unit.id;
      this.drawUnit(ctx, unit, x, y, isSelected);
    }

    // 3. Draw Weather tint
    if (state.weather === 'rain') {
      ctx.fillStyle = 'rgba(30, 50, 75, 0.14)';
      ctx.fillRect(-1000, -1000, 5000, 5000);
    } else if (state.weather === 'fog') {
      ctx.fillStyle = 'rgba(200, 210, 215, 0.12)';
      ctx.fillRect(-1000, -1000, 5000, 5000);
    } else if (state.weather === 'frost') {
      ctx.fillStyle = 'rgba(180, 220, 255, 0.10)';
      ctx.fillRect(-1000, -1000, 5000, 5000);
    }

    // 4. Draw Visual Effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age++;
      const t = fx.age / fx.maxAge;

      if (fx.type === 'tracer' && fx.fromX !== undefined && fx.fromY !== undefined) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 220, 120, ${1 - t})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(fx.fromX, fx.fromY);
        ctx.lineTo(fx.x, fx.y);
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'explosion') {
        ctx.save();
        const radius = 8 + t * 24;
        ctx.fillStyle = `rgba(255, 110, 40, ${(1 - t) * 0.7})`;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (fx.text) {
        ctx.save();
        ctx.font = 'bold 14px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000';
        ctx.fillText(fx.text, fx.x + 1, fx.y - 18 - t * 24 + 1);
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = 1 - t * 0.8;
        ctx.fillText(fx.text, fx.x, fx.y - 18 - t * 24);
        ctx.restore();
      }

      if (fx.age >= fx.maxAge) {
        this.effects.splice(i, 1);
      }
    }

    ctx.restore();
    this.renderMinimap();
  }

  private traceHex(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      const vx = cx + size * Math.cos(angle);
      const vy = cy + size * Math.sin(angle);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
  }

  private drawHexTile(
    ctx: CanvasRenderingContext2D,
    tile: HexTile,
    cx: number,
    cy: number,
    explored: boolean,
    visible: boolean
  ) {
    const info = TERRAIN_DATA[tile.terrain];
    ctx.save();
    this.traceHex(ctx, cx, cy, HEX_SIZE);
    ctx.fillStyle = explored ? info.color : '#1b1f1b';
    ctx.fill();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (!explored) {
      ctx.restore();
      return;
    }

    // Terrain details
    if (tile.terrain === 'forest') {
      ctx.fillStyle = info.accentColor;
      const offsets = [[-10, -8], [10, -6], [0, 8], [-8, 6], [9, 7]];
      for (const [ox, oy] of offsets) {
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (tile.terrain === 'hills') {
      ctx.strokeStyle = info.accentColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy + 8, 16, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy + 12, 10, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else if (tile.terrain === 'road') {
      ctx.strokeStyle = info.accentColor;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx - 18, cy);
      ctx.lineTo(cx + 18, cy);
      ctx.stroke();
    } else if (tile.terrain === 'river' || tile.terrain === 'sea') {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy - 4);
      ctx.quadraticCurveTo(cx - 4, cy - 8, cx + 4, cy - 4);
      ctx.quadraticCurveTo(cx + 10, cy, cx + 16, cy - 4);
      ctx.stroke();
    } else if (tile.terrain === 'bridge') {
      ctx.fillStyle = info.accentColor;
      ctx.fillRect(cx - 16, cy - 6, 32, 12);
      ctx.strokeStyle = '#3e2723';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - 16, cy - 6, 32, 12);
    } else if (tile.terrain === 'urban') {
      ctx.fillStyle = info.accentColor;
      ctx.fillRect(cx - 14, cy - 12, 10, 10);
      ctx.fillRect(cx + 2, cy - 10, 12, 12);
      ctx.fillRect(cx - 10, cy + 2, 12, 10);
      ctx.fillRect(cx + 4, cy + 4, 9, 8);
    }

    // Ownership border / VP star
    if (tile.isVictoryPoint || tile.isSupplyHub) {
      const flagColor =
        tile.owner === 'allies' ? '#4fc3f7' : tile.owner === 'axis' ? '#ef5350' : '#cfd8dc';
      ctx.fillStyle = flagColor;
      ctx.beginPath();
      ctx.arc(cx, cy - 22, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (tile.isVictoryPoint) {
        ctx.fillStyle = '#ffd54f';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★', cx, cy - 18.5);
      }
    }

    if (tile.name) {
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.font = '600 9px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tile.name, cx, cy + 27);
    }

    // Fog of war shroud (explored but not currently visible)
    if (!visible) {
      this.traceHex(ctx, cx, cy, HEX_SIZE);
      ctx.fillStyle = 'rgba(12, 15, 14, 0.52)';
      ctx.fill();
    }

    ctx.restore();
  }

  private drawUnit(
    ctx: CanvasRenderingContext2D,
    unit: Unit,
    cx: number,
    cy: number,
    isSelected: boolean
  ) {
    ctx.save();
    const w = 34;
    const h = 26;
    const x = cx - w / 2;
    const y = cy - h / 2 - 2;

    // Drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x + 2, y + 3, w, h);

    // Counter background
    const bg = unit.faction === 'allies' ? '#4a6b48' : '#5b4343';
    const border = isSelected
      ? '#ffd54f'
      : unit.faction === 'allies'
      ? '#9ccc65'
      : '#ef5350';

    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = isSelected ? 2.5 : 1.5;
    ctx.strokeRect(x, y, w, h);

    // Unit Silhouette / NATO Icon
    ctx.strokeStyle = '#f5f5f0';
    ctx.fillStyle = '#f5f5f0';
    ctx.lineWidth = 1.6;
    this.drawUnitSymbol(ctx, unit.type, cx, cy - 3);

    // HP Bar
    const hpRatio = Math.max(0, unit.hp / unit.maxHp);
    ctx.fillStyle = '#111';
    ctx.fillRect(x, y + h + 2, w, 4);
    ctx.fillStyle = hpRatio > 0.5 ? '#66bb6a' : hpRatio > 0.25 ? '#ffa726' : '#ef5350';
    ctx.fillRect(x, y + h + 2, w * hpRatio, 4);

    // Veterancy stars
    const vet = getVeterancyLevel(unit.xp);
    if (vet > 0) {
      ctx.fillStyle = '#ffd54f';
      ctx.font = '8px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('★'.repeat(vet), x + 1, y + 8);
    }

    // Entrenched shield indicator
    if (unit.entrenched > 0) {
      ctx.fillStyle = '#81c784';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`E${unit.entrenched}`, x + w - 1, y + 8);
    }

    // Supply warning badge
    if (unit.supplyStatus === 'cut_off') {
      ctx.fillStyle = '#ff5252';
      ctx.beginPath();
      ctx.arc(x + w - 2, y + h - 2, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (unit.supplyStatus === 'low') {
      ctx.fillStyle = '#ffb74d';
      ctx.beginPath();
      ctx.arc(x + w - 2, y + h - 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Action ready dot (for player units)
    if (
      unit.faction === this.engine.state.playerFaction &&
      (unit.moveLeft > 0 || !unit.hasAttacked)
    ) {
      ctx.fillStyle = '#4fc3f7';
      ctx.beginPath();
      ctx.arc(x + 3, y + h - 3, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawUnitSymbol(ctx: CanvasRenderingContext2D, type: UnitType, cx: number, cy: number) {
    ctx.beginPath();
    if (type === 'infantry') {
      // Crossed X
      ctx.moveTo(cx - 8, cy - 5);
      ctx.lineTo(cx + 8, cy + 5);
      ctx.moveTo(cx + 8, cy - 5);
      ctx.lineTo(cx - 8, cy + 5);
      ctx.stroke();
    } else if (type === 'engineer') {
      ctx.moveTo(cx - 8, cy + 4);
      ctx.lineTo(cx - 8, cy - 4);
      ctx.lineTo(cx + 8, cy - 4);
      ctx.lineTo(cx + 8, cy + 4);
      ctx.moveTo(cx, cy - 4);
      ctx.lineTo(cx, cy + 4);
      ctx.stroke();
    } else if (type === 'paratrooper') {
      ctx.arc(cx, cy - 2, 6, Math.PI, 0);
      ctx.moveTo(cx - 6, cy - 2);
      ctx.lineTo(cx, cy + 6);
      ctx.lineTo(cx + 6, cy - 2);
      ctx.stroke();
    } else if (type === 'recon') {
      ctx.moveTo(cx - 9, cy + 5);
      ctx.lineTo(cx + 9, cy - 5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 4, cy + 3, 2.5, 0, Math.PI * 2);
      ctx.arc(cx + 4, cy + 3, 2.5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (type === 'medium_tank' || type === 'heavy_tank') {
      // Tank oval + turret + barrel
      const rw = type === 'heavy_tank' ? 11 : 9;
      ctx.ellipse(cx, cy + 1, rw, 5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - 1);
      ctx.lineTo(cx + 12, cy - 1);
      ctx.stroke();
      if (type === 'heavy_tank') {
        ctx.fillRect(cx - 4, cy - 3, 8, 4);
      }
    } else if (type === 'artillery') {
      ctx.arc(cx, cy + 1, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy + 5);
      ctx.lineTo(cx + 8, cy - 5);
      ctx.stroke();
    } else if (type === 'anti_tank') {
      ctx.moveTo(cx - 8, cy + 5);
      ctx.lineTo(cx, cy - 6);
      ctx.lineTo(cx + 8, cy + 5);
      ctx.stroke();
    } else if (type === 'anti_air') {
      ctx.arc(cx, cy + 4, 6, Math.PI, 0);
      ctx.moveTo(cx - 3, cy - 2);
      ctx.lineTo(cx - 3, cy - 7);
      ctx.moveTo(cx + 3, cy - 2);
      ctx.lineTo(cx + 3, cy - 7);
      ctx.stroke();
    } else if (type === 'supply_truck') {
      ctx.rect(cx - 8, cy - 4, 12, 8);
      ctx.rect(cx + 4, cy - 1, 5, 5);
      ctx.stroke();
    }
  }

  private renderMinimap() {
    if (!this.minimap) return;
    const mctx = this.minimap.getContext('2d');
    if (!mctx) return;

    const state = this.engine.state;
    const mw = this.minimap.width;
    const mh = this.minimap.height;
    const cw = mw / state.width;
    const ch = mh / state.height;

    mctx.fillStyle = '#111';
    mctx.fillRect(0, 0, mw, mh);

    for (const tile of state.tiles) {
      const explored =
        !state.enableFogOfWar ||
        (state.playerFaction === 'allies' ? tile.exploredAllies : tile.exploredAxis);
      mctx.fillStyle = explored ? TERRAIN_DATA[tile.terrain].color : '#1b1f1b';
      mctx.fillRect(tile.q * cw, tile.r * ch, cw + 0.5, ch + 0.5);
      if (tile.isVictoryPoint && explored) {
        mctx.fillStyle =
          tile.owner === 'allies' ? '#4fc3f7' : tile.owner === 'axis' ? '#ef5350' : '#ffd54f';
        mctx.fillRect(tile.q * cw, tile.r * ch, Math.max(3, cw), Math.max(3, ch));
      }
    }

    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (u.faction !== state.playerFaction && !isHexVisibleToPlayer(state, u)) continue;
      mctx.fillStyle = u.faction === 'allies' ? '#9ccc65' : '#ff5252';
      mctx.fillRect(u.q * cw + 1, u.r * ch + 1, Math.max(3, cw - 1), Math.max(3, ch - 1));
    }
  }
}
