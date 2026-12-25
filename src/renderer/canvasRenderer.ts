import { TERRAIN_DATA } from '../data/terrain';
import { GameEngine } from '../engine/gameEngine';
import { getTile, HEX_SIZE, hexDistance, hexKey, hexToPixel, pixelToHex } from '../engine/hexMath';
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

  public camX = 20;
  public camY = 20;
  public zoom = 0.85;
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
      maxAge: event.type === 'tracer' ? 18 : 44,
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
    this.camX = Math.max(10, (this.canvas.width - mapW * this.zoom) / 2);
    this.camY = Math.max(10, (this.canvas.height - mapH * this.zoom) / 2);
  }

  public render() {
    const ctx = this.ctx;
    const state = this.engine.state;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.fillStyle = '#121614';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    ctx.save();
    ctx.translate(this.camX, this.camY);
    ctx.scale(this.zoom, this.zoom);

    const reachable = this.engine.getReachableForSelected();
    const attackables = this.engine.getAttackablesForSelected();
    const attackSet = new Set(attackables.map((c) => hexKey(c.q, c.r)));
    const airMission = state.activeAirMission;

    // 1. Hex Tiles & Nation Territory Tint
    for (const tile of state.tiles) {
      const { x, y } = hexToPixel(tile.q, tile.r, HEX_SIZE);
      const explored = !state.enableFogOfWar || tile.exploredByPlayer;
      const visible = isHexVisibleToPlayer(state, tile);

      this.drawHexTile(ctx, tile, x, y, explored, visible);

      // Air Mission range highlight
      if (airMission) {
        const d = hexDistance({ q: airMission.sourceCityQ, r: airMission.sourceCityR }, tile);
        if (d <= airMission.range) {
          ctx.save();
          this.traceHex(ctx, x, y, HEX_SIZE - 2);
          ctx.fillStyle = 'rgba(79, 195, 247, 0.16)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(79, 195, 247, 0.55)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
        }
      }

      const rKey = hexKey(tile.q, tile.r);
      if (
        reachable.has(rKey) &&
        (tile.q !== this.engine.getSelectedUnit()?.q || tile.r !== this.engine.getSelectedUnit()?.r)
      ) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 3);
        ctx.fillStyle = 'rgba(77, 208, 225, 0.22)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(77, 208, 225, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }

      if (attackSet.has(rKey)) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 3);
        ctx.fillStyle = 'rgba(239, 83, 80, 0.28)';
        ctx.fill();
        ctx.strokeStyle = '#ff5252';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }

      if (state.selectedHex && state.selectedHex.q === tile.q && state.selectedHex.r === tile.r) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 2);
        ctx.strokeStyle = '#ffd54f';
        ctx.lineWidth = 2.8;
        ctx.stroke();
        ctx.restore();
      } else if (this.hoverHex && this.hoverHex.q === tile.q && this.hoverHex.r === tile.r) {
        ctx.save();
        this.traceHex(ctx, x, y, HEX_SIZE - 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Draw Cities (above territory, below units)
    for (const tile of state.tiles) {
      if (!tile.city) continue;
      if (state.enableFogOfWar && !tile.exploredByPlayer) continue;
      const { x, y } = hexToPixel(tile.q, tile.r, HEX_SIZE);
      this.drawCity(ctx, tile, x, y);
    }

    // 3. Draw Units
    for (const unit of state.units) {
      if (unit.hp <= 0) continue;
      if (!isHexVisibleToPlayer(state, unit)) continue;
      const { x, y } = hexToPixel(unit.q, unit.r, HEX_SIZE);
      this.drawUnit(ctx, unit, x, y, state.selectedUnitId === unit.id);
    }

    // 4. Visual Effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age++;
      const t = fx.age / fx.maxAge;
      if (fx.type === 'tracer' && fx.fromX !== undefined && fx.fromY !== undefined) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 224, 130, ${1 - t})`;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(fx.fromX, fx.fromY);
        ctx.lineTo(fx.x, fx.y);
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'explosion') {
        ctx.save();
        ctx.fillStyle = `rgba(255, 100, 35, ${(1 - t) * 0.75})`;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, 7 + t * 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (fx.text) {
        ctx.save();
        ctx.font = 'bold 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000';
        ctx.fillText(fx.text, fx.x + 1, fx.y - 16 - t * 22 + 1);
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = 1 - t * 0.75;
        ctx.fillText(fx.text, fx.x, fx.y - 16 - t * 22);
        ctx.restore();
      }
      if (fx.age >= fx.maxAge) this.effects.splice(i, 1);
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
    ctx.fillStyle = explored ? info.color : '#1a1e1a';
    ctx.fill();

    // Nation territory tint
    if (explored && tile.nation && tile.terrain !== 'sea') {
      const n = this.engine.state.nations[tile.nation];
      if (n) {
        ctx.fillStyle = n.color;
        ctx.fill();
      }
    }

    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    if (!explored) {
      ctx.restore();
      return;
    }

    // Terrain details
    if (tile.terrain === 'forest') {
      ctx.fillStyle = info.accentColor;
      [[-8, -6], [8, -5], [0, 7]].forEach(([ox, oy]) => {
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, 5, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (tile.terrain === 'hills') {
      ctx.strokeStyle = info.accentColor;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy + 7, 13, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else if (tile.terrain === 'sea' || tile.terrain === 'river') {
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy);
      ctx.quadraticCurveTo(cx, cy - 4, cx + 10, cy);
      ctx.stroke();
    } else if (tile.terrain === 'bridge') {
      ctx.fillStyle = info.accentColor;
      ctx.fillRect(cx - 14, cy - 5, 28, 10);
    }

    if (tile.isOilField) {
      ctx.fillStyle = '#212121';
      ctx.fillRect(cx - 5, cy - 6, 10, 12);
      ctx.fillStyle = '#ffd54f';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⛽', cx, cy + 3);
    }

    // Crisp nation border edges
    if (tile.nation && tile.terrain !== 'sea') {
      const n = this.engine.state.nations[tile.nation];
      const dirs = (tile.r & 1) === 0
        ? [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]]
        : [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];
      // Map neighbor index to hex edge vertices
      const edgeVerts = [
        [0, 1], [5, 0], [4, 5], [3, 4], [2, 3], [1, 2],
      ];
      ctx.strokeStyle = n.borderColor;
      ctx.lineWidth = 2;
      dirs.forEach(([dq, dr], idx) => {
        const nt = getTile(this.engine.state, tile.q + dq, tile.r + dr);
        if (!nt || nt.nation !== tile.nation) {
          const [v1, v2] = edgeVerts[idx];
          const a1 = (Math.PI / 180) * (60 * v1 - 30);
          const a2 = (Math.PI / 180) * (60 * v2 - 30);
          ctx.beginPath();
          ctx.moveTo(cx + (HEX_SIZE - 1) * Math.cos(a1), cy + (HEX_SIZE - 1) * Math.sin(a1));
          ctx.lineTo(cx + (HEX_SIZE - 1) * Math.cos(a2), cy + (HEX_SIZE - 1) * Math.sin(a2));
          ctx.stroke();
        }
      });
    }

    if (!visible) {
      this.traceHex(ctx, cx, cy, HEX_SIZE);
      ctx.fillStyle = 'rgba(10, 12, 10, 0.48)';
      ctx.fill();
    }

    ctx.restore();
  }

  private drawCity(ctx: CanvasRenderingContext2D, tile: HexTile, cx: number, cy: number) {
    const c = tile.city!;
    const nation = tile.nation ? this.engine.state.nations[tile.nation] : null;

    ctx.save();
    // City Base
    ctx.fillStyle = '#373530';
    ctx.fillRect(cx - 14, cy - 10, 28, 18);
    ctx.strokeStyle = nation ? nation.borderColor : '#aaa';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - 14, cy - 10, 28, 18);

    // Buildings
    ctx.fillStyle = '#757068';
    ctx.fillRect(cx - 11, cy - 7, 7, 12);
    ctx.fillRect(cx - 2, cy - 11, 7, 16);
    ctx.fillRect(cx + 6, cy - 5, 6, 10);

    // Capital Star or Airport badge
    if (c.isCapital) {
      ctx.fillStyle = '#ffd54f';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('★', cx - 12, cy - 13);
    }
    if (c.hasAirport) {
      ctx.fillStyle = '#81d4fa';
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✈', cx + 11, cy - 13);
    }

    // City HP Bar
    const hpRatio = Math.max(0, c.hp / c.maxHp);
    ctx.fillStyle = '#111';
    ctx.fillRect(cx - 14, cy + 10, 28, 3);
    ctx.fillStyle = hpRatio > 0.5 ? '#ffd54f' : '#ff5252';
    ctx.fillRect(cx - 14, cy + 10, 28 * hpRatio, 3);

    // City Nameplate
    ctx.font = '600 9px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000';
    ctx.fillText(c.name, cx + 1, cy + 23);
    ctx.fillStyle = '#f5f5f0';
    ctx.fillText(c.name, cx, cy + 22);

    ctx.restore();
  }

  private drawUnit(ctx: CanvasRenderingContext2D, unit: Unit, cx: number, cy: number, isSelected: boolean) {
    const nation = this.engine.state.nations[unit.nation];
    const gen = unit.generalId ? this.engine.state.generals[unit.generalId] : null;

    ctx.save();
    const w = 32;
    const h = 24;
    const x = cx - w / 2;
    const y = cy - h / 2 - 2;

    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(x + 2, y + 2, w, h);

    ctx.fillStyle = nation.faction === 'axis' ? '#4a3d3d' : '#3d4f40';
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = isSelected ? '#ffd54f' : nation.borderColor;
    ctx.lineWidth = isSelected ? 2.5 : 1.5;
    ctx.strokeRect(x, y, w, h);

    // Unit symbol
    ctx.strokeStyle = '#f5f5f0';
    ctx.fillStyle = '#f5f5f0';
    ctx.lineWidth = 1.5;
    if (unit.isEmbarked) {
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx + 6, cy + 5);
      ctx.lineTo(cx - 6, cy + 5);
      ctx.closePath();
      ctx.stroke();
    } else {
      this.drawUnitSymbol(ctx, unit.type, cx, cy - 2);
    }

    // HP Bar
    const hpRatio = Math.max(0, unit.hp / unit.maxHp);
    ctx.fillStyle = '#111';
    ctx.fillRect(x, y + h + 1, w, 4);
    ctx.fillStyle = hpRatio > 0.5 ? '#66bb6a' : hpRatio > 0.25 ? '#ffa726' : '#ef5350';
    ctx.fillRect(x, y + h + 1, w * hpRatio, 4);

    // Stack indicator (1x/2x/3x)
    if (unit.stackSize > 1) {
      ctx.fillStyle = '#ffd54f';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${unit.stackSize}x`, x + w - 2, y + 8);
    }

    // General Star Badge
    if (gen) {
      ctx.fillStyle = '#ffd54f';
      ctx.beginPath();
      ctx.arc(x + 4, y + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.font = 'bold 7px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('★', x + 4, y + 6.5);
    }

    // Ready action dot
    if (unit.nation === this.engine.state.playerNation && (unit.moveLeft > 0 || !unit.hasAttacked)) {
      ctx.fillStyle = '#4fc3f7';
      ctx.beginPath();
      ctx.arc(x + w - 3, y + h - 3, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawUnitSymbol(ctx: CanvasRenderingContext2D, type: UnitType, cx: number, cy: number) {
    ctx.beginPath();
    if (type === 'infantry' || type === 'commando') {
      ctx.moveTo(cx - 8, cy - 5);
      ctx.lineTo(cx + 8, cy + 5);
      ctx.moveTo(cx + 8, cy - 5);
      ctx.lineTo(cx - 8, cy + 5);
      ctx.stroke();
    } else if (type === 'motorized_inf') {
      ctx.moveTo(cx - 8, cy - 5);
      ctx.lineTo(cx + 8, cy + 5);
      ctx.moveTo(cx + 8, cy - 5);
      ctx.lineTo(cx - 8, cy + 5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 5, cy + 6, 2, 0, Math.PI * 2);
      ctx.arc(cx + 5, cy + 6, 2, 0, Math.PI * 2);
      ctx.stroke();
    } else if (type === 'armored_car') {
      ctx.rect(cx - 8, cy - 4, 16, 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 5, cy + 5, 2, 0, Math.PI * 2);
      ctx.arc(cx + 5, cy + 5, 2, 0, Math.PI * 2);
      ctx.stroke();
    } else if (type === 'medium_tank' || type === 'heavy_tank') {
      ctx.ellipse(cx, cy + 1, type === 'heavy_tank' ? 10 : 8, 4.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - 1);
      ctx.lineTo(cx + 12, cy - 1);
      ctx.stroke();
    } else if (type === 'field_artillery') {
      ctx.arc(cx, cy + 1, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy + 5);
      ctx.lineTo(cx + 8, cy - 5);
      ctx.stroke();
    } else if (type === 'rocket_artillery') {
      ctx.moveTo(cx - 8, cy + 4);
      ctx.lineTo(cx + 6, cy - 5);
      ctx.moveTo(cx - 5, cy + 6);
      ctx.lineTo(cx + 9, cy - 3);
      ctx.stroke();
    } else {
      // Naval warship silhouette
      ctx.moveTo(cx - 11, cy + 2);
      ctx.lineTo(cx + 11, cy + 2);
      ctx.lineTo(cx + 8, cy + 6);
      ctx.lineTo(cx - 8, cy + 6);
      ctx.closePath();
      ctx.moveTo(cx - 4, cy + 2);
      ctx.lineTo(cx - 4, cy - 4);
      ctx.lineTo(cx + 4, cy - 4);
      ctx.lineTo(cx + 4, cy + 2);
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
      mctx.fillStyle = TERRAIN_DATA[tile.terrain].color;
      mctx.fillRect(tile.q * cw, tile.r * ch, cw + 0.5, ch + 0.5);
      if (tile.nation && tile.terrain !== 'sea') {
        mctx.fillStyle = state.nations[tile.nation].color;
        mctx.fillRect(tile.q * cw, tile.r * ch, cw + 0.5, ch + 0.5);
      }
      if (tile.city) {
        mctx.fillStyle = tile.city.isCapital ? '#ffd54f' : '#ffffff';
        mctx.fillRect(tile.q * cw, tile.r * ch, Math.max(2.5, cw), Math.max(2.5, ch));
      }
    }
  }
}
