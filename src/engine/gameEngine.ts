import { SCENARIOS } from '../data/scenarios';
import { DOCTRINE_COSTS, UNIT_TEMPLATES } from '../data/units';
import type {
  CombatLogEntry,
  DoctrineType,
  Faction,
  GameState,
  HexCoord,
  Unit,
  UnitType,
  WeatherType,
} from '../types/game';
import { calculateCombatPreview, executeCombat, type CombatResult } from './combat';
import {
  computeReachableHexes,
  getAttackableHexes,
  getNeighbors,
  getTile,
  getUnitAt,
  hexDistance,
  hexKey,
  parseHexKey,
} from './hexMath';
import { sound } from './sound';
import { updateFogOfWar, updateSupplyNetwork } from './supplyAndFog';

const SAVE_KEY = 'iron_front_1944_save_v1';

export class GameEngine {
  public state: GameState;
  public onVisualEvent?: (event: {
    type: 'explosion' | 'tracer' | 'text' | 'capture';
    q: number;
    r: number;
    fromQ?: number;
    fromR?: number;
    text?: string;
    color?: string;
  }) => void;

  constructor(scenarioId: string = 'normandy_1944') {
    this.state = this.createScenarioState(scenarioId);
  }

  public createScenarioState(scenarioId: string): GameState {
    const def = SCENARIOS.find((s) => s.config.id === scenarioId) || SCENARIOS[0];
    const built = def.build();

    const state: GameState = {
      scenarioId: def.config.id,
      scenarioTitle: def.config.title,
      turn: 1,
      maxTurns: def.config.maxTurns,
      activeFaction: def.config.playerFaction,
      playerFaction: def.config.playerFaction,
      weather: def.config.defaultWeather,
      width: def.config.width,
      height: def.config.height,
      tiles: built.tiles,
      units: built.units,
      resources: {
        allies: { ...built.initialResources.allies, manpowerIncome: 0, fuelIncome: 0, munitionsIncome: 0 },
        axis: { ...built.initialResources.axis, manpowerIncome: 0, fuelIncome: 0, munitionsIncome: 0 },
      },
      vpTarget: def.config.vpTarget,
      selectedUnitId: null,
      selectedHex: null,
      activeDoctrine: null,
      showSupplyOverlay: false,
      enableFogOfWar: true,
      winner: null,
      winReason: null,
      logs: [
        {
          turn: 1,
          faction: 'system',
          type: 'system',
          message: `Operation "${def.config.title}" commenced. Capture ${def.config.vpTarget} Victory Points.`,
        },
      ],
    };

    this.recalcIncomes(state);
    updateSupplyNetwork(state);
    updateFogOfWar(state);
    return state;
  }

  public loadScenario(scenarioId: string): void {
    this.state = this.createScenarioState(scenarioId);
  }

  public addLog(faction: Faction | 'system', type: CombatLogEntry['type'], message: string): void {
    this.state.logs.unshift({
      turn: this.state.turn,
      faction,
      type,
      message,
    });
    if (this.state.logs.length > 60) {
      this.state.logs.pop();
    }
  }

  public recalcIncomes(state: GameState = this.state): void {
    for (const f of ['allies', 'axis'] as Faction[]) {
      let mp = 35;
      let fu = 25;
      let mu = 30;
      for (const tile of state.tiles) {
        if (tile.owner === f) {
          if (tile.isVictoryPoint) {
            mp += 18;
            mu += 15;
            fu += 10;
          } else if (tile.isSupplyHub) {
            fu += 12;
            mu += 10;
          }
          if (tile.isFactory) {
            mu += 18;
            mp += 10;
          }
        }
      }
      state.resources[f].manpowerIncome = mp;
      state.resources[f].fuelIncome = fu;
      state.resources[f].munitionsIncome = mu;
    }
  }

  public getVictoryPoints(faction: Faction): number {
    return this.state.tiles.filter((t) => t.isVictoryPoint && t.owner === faction).length;
  }

  public getSelectedUnit(): Unit | undefined {
    if (!this.state.selectedUnitId) return undefined;
    return this.state.units.find((u) => u.id === this.state.selectedUnitId && u.hp > 0);
  }

  public moveUnit(unit: Unit, targetQ: number, targetR: number): boolean {
    if (unit.faction !== this.state.activeFaction || this.state.winner) return false;
    const reachable = computeReachableHexes(this.state, unit);
    const key = hexKey(targetQ, targetR);
    const cost = reachable.costs.get(key);
    if (cost === undefined) return false;

    const tpl = UNIT_TEMPLATES[unit.type];
    unit.q = targetQ;
    unit.r = targetR;
    unit.moveLeft = Math.max(0, Number((unit.moveLeft - cost).toFixed(2)));
    unit.entrenched = 0;

    if (tpl.maxFuel > 0) {
      unit.fuel = Math.max(0, unit.fuel - Math.max(1, Math.round(cost)));
    }

    sound.playMove();

    // Capture tile if unit can capture
    const tile = getTile(this.state, targetQ, targetR);
    if (tile && tpl.canCapture && tile.owner !== unit.faction && tile.terrain !== 'sea') {
      tile.owner = unit.faction;
      if (tile.isVictoryPoint || tile.isSupplyHub) {
        sound.playCapture();
        this.onVisualEvent?.({ type: 'capture', q: targetQ, r: targetR, text: 'CAPTURED!', color: '#f4d03f' });
        this.addLog(
          unit.faction,
          'capture',
          `${unit.name} captured ${tile.name || 'sector'}!`
        );
      }
      this.recalcIncomes();
      this.checkVictory();
    }

    updateSupplyNetwork(this.state);
    updateFogOfWar(this.state);
    return true;
  }

  public attackUnit(attacker: Unit, defender: Unit): CombatResult | null {
    if (attacker.faction !== this.state.activeFaction || this.state.winner) return null;
    const attackables = getAttackableHexes(this.state, attacker);
    const canHit = attackables.some((c) => c.q === defender.q && c.r === defender.r);
    if (!canHit) return null;

    const result = executeCombat(this.state, attacker, defender);
    sound.playCannon();

    this.onVisualEvent?.({
      type: 'tracer',
      fromQ: attacker.q,
      fromR: attacker.r,
      q: defender.q,
      r: defender.r,
    });
    this.onVisualEvent?.({
      type: 'explosion',
      q: defender.q,
      r: defender.r,
      text: `-${result.defenderLoss}`,
      color: '#ff5252',
    });

    if (result.attackerLoss > 0) {
      this.onVisualEvent?.({
        type: 'text',
        q: attacker.q,
        r: attacker.r,
        text: `-${result.attackerLoss}`,
        color: '#ffb74d',
      });
    }

    let msg = `${attacker.name} attacked ${defender.name}: -${result.defenderLoss} HP`;
    if (result.attackerLoss > 0) msg += ` (took -${result.attackerLoss})`;
    if (result.defenderRetreatedTo) msg += ` — Defender retreated!`;
    if (result.overrun) msg += ` — OVERRUN!`;
    if (result.defenderDestroyed) msg += ` — DESTROYED!`;

    this.addLog(attacker.faction, 'combat', msg);

    // Clean up destroyed units
    this.state.units = this.state.units.filter((u) => u.hp > 0);
    if (this.state.selectedUnitId === attacker.id && attacker.hp <= 0) {
      this.state.selectedUnitId = null;
    }

    updateSupplyNetwork(this.state);
    updateFogOfWar(this.state);
    this.checkVictory();
    return result;
  }

  public entrenchUnit(unit: Unit): boolean {
    if (unit.faction !== this.state.activeFaction || unit.moveLeft < 1 || unit.entrenched >= 2) return false;
    unit.entrenched += 1;
    unit.moveLeft = 0;
    sound.playClick();
    this.onVisualEvent?.({ type: 'text', q: unit.q, r: unit.r, text: `DIG IN (Lv${unit.entrenched})`, color: '#a5d6a7' });
    return true;
  }

  public resupplyUnit(unit: Unit): boolean {
    if (unit.faction !== this.state.activeFaction || unit.moveLeft < 1) return false;
    if (unit.supplyStatus === 'cut_off') return false;
    const tpl = UNIT_TEMPLATES[unit.type];
    unit.ammo = tpl.maxAmmo;
    unit.fuel = tpl.maxFuel;
    unit.morale = Math.min(tpl.maxMorale, unit.morale + 15);
    unit.moveLeft = 0;
    sound.playClick();
    this.onVisualEvent?.({ type: 'text', q: unit.q, r: unit.r, text: 'RESUPPLIED', color: '#81d4fa' });
    return true;
  }

  public reinforceUnit(unit: Unit): boolean {
    if (unit.faction !== this.state.activeFaction || unit.moveLeft < 1) return false;
    if (unit.supplyStatus === 'cut_off') return false;
    const tpl = UNIT_TEMPLATES[unit.type];
    if (unit.hp >= tpl.maxHp) return false;

    const res = this.state.resources[unit.faction];
    const mpCost = 25;
    const muCost = 15;
    if (res.manpower < mpCost || res.munitions < muCost) return false;

    res.manpower -= mpCost;
    res.munitions -= muCost;
    const heal = Math.min(tpl.maxHp - unit.hp, 30);
    unit.hp += heal;
    unit.moveLeft = 0;
    sound.playClick();
    this.onVisualEvent?.({ type: 'text', q: unit.q, r: unit.r, text: `+${heal} HP`, color: '#81c784' });
    return true;
  }

  public buildBridge(unit: Unit, targetQ: number, targetR: number): boolean {
    const tpl = UNIT_TEMPLATES[unit.type];
    if (!tpl.canBuildBridge || unit.faction !== this.state.activeFaction || unit.moveLeft < 1) return false;
    const tile = getTile(this.state, targetQ, targetR);
    if (!tile || tile.terrain !== 'river') return false;
    if (hexDistance(unit, { q: targetQ, r: targetR }) !== 1) return false;

    const res = this.state.resources[unit.faction];
    if (res.munitions < 20) return false;

    res.munitions -= 20;
    tile.terrain = 'bridge';
    tile.name = 'Engineer Pontoon';
    unit.moveLeft = 0;
    sound.playCapture();
    this.addLog(unit.faction, 'system', `${unit.name} constructed a pontoon bridge at (${targetQ},${targetR}).`);
    updateSupplyNetwork(this.state);
    return true;
  }

  public recruitUnit(type: UnitType, q: number, r: number): Unit | null {
    const faction = this.state.activeFaction;
    const tile = getTile(this.state, q, r);
    if (!tile || tile.owner !== faction || (!tile.isFactory && !tile.isSupplyHub)) return null;
    if (getUnitAt(this.state, q, r)) return null;

    const tpl = UNIT_TEMPLATES[type];
    const res = this.state.resources[faction];
    if (
      res.manpower < tpl.costManpower ||
      res.munitions < tpl.costMunitions ||
      res.fuel < tpl.costFuel
    ) {
      return null;
    }

    res.manpower -= tpl.costManpower;
    res.munitions -= tpl.costMunitions;
    res.fuel -= tpl.costFuel;

    const newId = `u_rec_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const unit: Unit = {
      id: newId,
      type,
      faction,
      name: faction === 'allies' ? tpl.nameAllies : tpl.nameAxis,
      q,
      r,
      hp: tpl.maxHp,
      maxHp: tpl.maxHp,
      morale: tpl.maxMorale,
      maxMorale: tpl.maxMorale,
      ammo: tpl.maxAmmo,
      maxAmmo: tpl.maxAmmo,
      fuel: tpl.maxFuel,
      maxFuel: tpl.maxFuel,
      moveLeft: 1, // Newly deployed units can step out 1 hex
      maxMove: tpl.movePoints,
      hasAttacked: true,
      entrenched: 0,
      xp: 0,
      suppressed: false,
      supplyStatus: 'supplied',
    };

    this.state.units.push(unit);
    sound.playCapture();
    this.addLog(faction, 'system', `Deployed ${unit.name} at ${tile.name || `(${q},${r})`}.`);
    updateSupplyNetwork(this.state);
    updateFogOfWar(this.state);
    return unit;
  }

  public executeDoctrine(doctrine: DoctrineType, target: HexCoord): boolean {
    const faction = this.state.activeFaction;
    const cost = DOCTRINE_COSTS[doctrine];
    const res = this.state.resources[faction];
    if (res.commandPoints < cost.cp || res.munitions < cost.munitions) return false;

    const tile = getTile(this.state, target.q, target.r);
    if (!tile) return false;

    if (doctrine === 'air_recon') {
      res.commandPoints -= cost.cp;
      res.munitions -= cost.munitions;
      for (const t of this.state.tiles) {
        if (hexDistance(t, target) <= 3) {
          t.reconRevealTurns = 2;
        }
      }
      sound.playClick();
      this.addLog(faction, 'doctrine', `Air Recon Sortie revealed sector (${target.q},${target.r}).`);
      updateFogOfWar(this.state);
      return true;
    }

    if (doctrine === 'artillery_barrage') {
      res.commandPoints -= cost.cp;
      res.munitions -= cost.munitions;
      const area = [target, ...getNeighbors(target.q, target.r, this.state.width, this.state.height)];
      let hits = 0;
      for (const c of area) {
        const u = getUnitAt(this.state, c.q, c.r);
        if (u && u.faction !== faction) {
          const dmg = c.q === target.q && c.r === target.r ? 26 : 14;
          u.hp = Math.max(0, u.hp - dmg);
          u.morale = Math.max(0, u.morale - 28);
          u.suppressed = true;
          hits++;
          this.onVisualEvent?.({ type: 'explosion', q: c.q, r: c.r, text: `-${dmg}`, color: '#ff7043' });
        }
      }
      sound.playCannon();
      this.state.units = this.state.units.filter((u) => u.hp > 0);
      this.addLog(faction, 'doctrine', `Off-Map Artillery Barrage hit ${hits} enemy unit(s).`);
      updateFogOfWar(this.state);
      this.checkVictory();
      return true;
    }

    if (doctrine === 'tactical_airstrike') {
      const targetUnit = getUnitAt(this.state, target.q, target.r);
      if (!targetUnit || targetUnit.faction === faction) return false;
      res.commandPoints -= cost.cp;
      res.munitions -= cost.munitions;

      // Check nearby enemy Anti-Air protection
      const hasAA = this.state.units.some(
        (u) => u.faction === targetUnit.faction && u.type === 'anti_air' && u.hp > 0 && hexDistance(u, target) <= 2
      );
      const dmg = hasAA ? 18 : 42;
      targetUnit.hp = Math.max(0, targetUnit.hp - dmg);
      targetUnit.morale = Math.max(0, targetUnit.morale - 25);
      targetUnit.suppressed = true;
      sound.playCannon();
      this.onVisualEvent?.({
        type: 'explosion',
        q: target.q,
        r: target.r,
        text: hasAA ? `-${dmg} (AA!)` : `-${dmg}`,
        color: '#ff5252',
      });
      this.state.units = this.state.units.filter((u) => u.hp > 0);
      this.addLog(
        faction,
        'doctrine',
        `Tactical Airstrike on ${targetUnit.name}: -${dmg} HP${hasAA ? ' (mitigated by AA)' : ''}.`
      );
      updateFogOfWar(this.state);
      this.checkVictory();
      return true;
    }

    if (doctrine === 'emergency_resupply') {
      const unit = getUnitAt(this.state, target.q, target.r);
      if (!unit || unit.faction !== faction) return false;
      res.commandPoints -= cost.cp;
      res.munitions -= cost.munitions;
      const tpl = UNIT_TEMPLATES[unit.type];
      unit.ammo = tpl.maxAmmo;
      unit.fuel = tpl.maxFuel;
      unit.morale = Math.min(tpl.maxMorale, unit.morale + 25);
      sound.playCapture();
      this.onVisualEvent?.({ type: 'text', q: target.q, r: target.r, text: 'AIR-DROP!', color: '#81d4fa' });
      this.addLog(faction, 'doctrine', `Air-Drop Resupply delivered to ${unit.name}.`);
      return true;
    }

    if (doctrine === 'forced_march') {
      const unit = getUnitAt(this.state, target.q, target.r);
      if (!unit || unit.faction !== faction) return false;
      res.commandPoints -= cost.cp;
      res.munitions -= cost.munitions;
      unit.moveLeft += 2;
      sound.playClick();
      this.onVisualEvent?.({ type: 'text', q: target.q, r: target.r, text: '+2 MOVE', color: '#ffd54f' });
      this.addLog(faction, 'doctrine', `Forced March ordered for ${unit.name}.`);
      return true;
    }

    return false;
  }

  public startFactionTurn(faction: Faction): void {
    this.state.activeFaction = faction;
    this.state.selectedUnitId = null;
    this.state.activeDoctrine = null;

    // If cycling back to playerFaction, advance turn & weather
    if (faction === this.state.playerFaction) {
      this.state.turn += 1;
      for (const tile of this.state.tiles) {
        if (tile.reconRevealTurns > 0) tile.reconRevealTurns -= 1;
      }

      // Dynamic weather shift (20% chance)
      if (Math.random() < 0.22) {
        const weathers: WeatherType[] = ['clear', 'clear', 'rain', 'fog', 'frost'];
        const nextW = weathers[Math.floor(Math.random() * weathers.length)];
        if (nextW !== this.state.weather) {
          this.state.weather = nextW;
          this.addLog('system', 'system', `Weather shifted to ${nextW.toUpperCase()}.`);
        }
      }
    }

    // Income
    this.recalcIncomes();
    const res = this.state.resources[faction];
    res.manpower += res.manpowerIncome;
    res.fuel += res.fuelIncome;
    res.munitions += res.munitionsIncome;
    res.commandPoints = Math.min(12, res.commandPoints + 2);

    // Refresh units & apply supply attrition / auto-resupply
    updateSupplyNetwork(this.state);
    for (const u of this.state.units) {
      if (u.faction !== faction) continue;
      const tpl = UNIT_TEMPLATES[u.type];
      u.moveLeft = tpl.movePoints;
      u.hasAttacked = false;
      u.suppressed = false;

      if (u.supplyStatus === 'supplied') {
        u.ammo = Math.min(tpl.maxAmmo, u.ammo + 2);
        u.fuel = Math.min(tpl.maxFuel, u.fuel + 3);
        u.morale = Math.min(tpl.maxMorale, u.morale + 8);
      } else if (u.supplyStatus === 'low') {
        u.ammo = Math.min(tpl.maxAmmo, u.ammo + 1);
        u.fuel = Math.min(tpl.maxFuel, u.fuel + 1);
      } else {
        // Cut off attrition!
        u.morale = Math.max(10, u.morale - 15);
        u.hp = Math.max(1, u.hp - 6);
      }
    }

    updateFogOfWar(this.state);
    this.checkVictory();
  }

  public checkVictory(): void {
    if (this.state.winner) return;

    const alliesVP = this.getVictoryPoints('allies');
    const axisVP = this.getVictoryPoints('axis');
    const alliesUnits = this.state.units.filter((u) => u.faction === 'allies' && u.hp > 0).length;
    const axisUnits = this.state.units.filter((u) => u.faction === 'axis' && u.hp > 0).length;

    if (axisUnits === 0 || alliesVP >= this.state.vpTarget) {
      this.state.winner = 'allies';
      this.state.winReason =
        axisUnits === 0
          ? 'All Axis combat forces eliminated!'
          : `Allies secured ${alliesVP} Victory Points!`;
      return;
    }

    if (alliesUnits === 0 || axisVP >= this.state.vpTarget) {
      this.state.winner = 'axis';
      this.state.winReason =
        alliesUnits === 0
          ? 'All Allied combat forces eliminated!'
          : `Axis secured ${axisVP} Victory Points!`;
      return;
    }

    if (this.state.turn > this.state.maxTurns) {
      if (alliesVP > axisVP) {
        this.state.winner = 'allies';
        this.state.winReason = `Turn limit reached — Allies lead ${alliesVP} to ${axisVP} VP.`;
      } else if (axisVP > alliesVP) {
        this.state.winner = 'axis';
        this.state.winReason = `Turn limit reached — Axis lead ${axisVP} to ${alliesVP} VP.`;
      } else {
        this.state.winner = 'draw';
        this.state.winReason = `Stalemate at Turn ${this.state.maxTurns} (${alliesVP}–${axisVP} VP).`;
      }
    }
  }

  public getReachableForSelected(): Map<string, number> {
    const u = this.getSelectedUnit();
    if (!u || u.faction !== this.state.playerFaction) return new Map();
    return computeReachableHexes(this.state, u).costs;
  }

  public getAttackablesForSelected(): HexCoord[] {
    const u = this.getSelectedUnit();
    if (!u || u.faction !== this.state.playerFaction) return [];
    return getAttackableHexes(this.state, u);
  }

  public getCombatPreview(targetQ: number, targetR: number) {
    const atk = this.getSelectedUnit();
    const def = getUnitAt(this.state, targetQ, targetR);
    if (!atk || !def || atk.faction === def.faction) return null;
    const attackables = getAttackableHexes(this.state, atk);
    if (!attackables.some((c) => c.q === targetQ && c.r === targetR)) return null;
    return calculateCombatPreview(this.state, atk, def);
  }

  public saveToLocalStorage(): void {
    localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
  }

  public loadFromLocalStorage(): boolean {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as GameState;
      if (parsed && parsed.tiles && parsed.units) {
        this.state = parsed;
        updateSupplyNetwork(this.state);
        updateFogOfWar(this.state);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  public exportJSON(): string {
    return JSON.stringify(this.state, null, 2);
  }

  public importJSON(json: string): boolean {
    try {
      const parsed = JSON.parse(json) as GameState;
      if (parsed && parsed.tiles && parsed.units) {
        this.state = parsed;
        updateSupplyNetwork(this.state);
        updateFogOfWar(this.state);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }
}

export { parseHexKey };
