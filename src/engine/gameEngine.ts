import { INITIAL_GENERALS } from '../data/nations';
import { CONQUEST_SCENARIOS, createWC3Unit } from '../data/scenarios';
import { AIR_STRIKE_COSTS, TECH_UPGRADE_INFO, UNIT_TEMPLATES } from '../data/units';
import type {
  CombatLogEntry,
  GameState,
  General,
  HexCoord,
  NationId,
  TechCategory,
  Unit,
  UnitType,
  WeatherType,
} from '../types/game';
import { calculateCombatPreview, executeCombat } from './combat';
import {
  areEnemies,
  computeReachableHexes,
  getAttackableHexes,
  getNeighbors,
  getTile,
  getUnitAt,
  hexDistance,
  hexKey,
} from './hexMath';
import { sound } from './sound';
import { updateFogOfWar } from './supplyAndFog';

const SAVE_KEY = 'iron_front_wc3_save_v1';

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

  constructor(scenarioId: string = 'conquest_1939', playerNation: NationId = 'germany') {
    this.state = this.createScenarioState(scenarioId, playerNation);
  }

  public createScenarioState(scenarioId: string, playerNation: NationId): GameState {
    const def = CONQUEST_SCENARIOS.find((s) => s.config.id === scenarioId) || CONQUEST_SCENARIOS[0];
    const validPlayer = def.config.playableNations.includes(playerNation)
      ? playerNation
      : def.config.playableNations[0];
    const built = def.build(validPlayer);

    const generals: Record<string, General> = {};
    for (const g of INITIAL_GENERALS) {
      generals[g.id] = { ...g, assignedUnitId: null };
    }
    for (const u of built.units) {
      if (u.generalId && generals[u.generalId]) {
        generals[u.generalId].assignedUnitId = u.id;
      }
    }

    const state: GameState = {
      scenarioId: def.config.id,
      scenarioTitle: def.config.title,
      year: def.config.year,
      turn: 1,
      maxTurns: def.config.maxTurns,
      playerNation: validPlayer,
      activeNation: validPlayer,
      turnOrder: [
        validPlayer,
        ...built.turnOrder.filter((n) => n !== validPlayer),
      ],
      weather: 'clear',
      width: def.config.width,
      height: def.config.height,
      tiles: built.tiles,
      units: built.units,
      nations: built.nations,
      generals,
      selectedUnitId: null,
      selectedHex: null,
      activeAirMission: null,
      enableFogOfWar: false, // WC3 style: theater map visible by default, toggleable
      winner: null,
      winReason: null,
      logs: [
        {
          turn: 1,
          nation: validPlayer,
          type: 'system',
          message: `Commanding ${built.nations[validPlayer].name} in ${def.config.title}.`,
        },
      ],
    };

    this.recalcIncomes(state);
    updateFogOfWar(state);
    return state;
  }

  public loadScenario(scenarioId: string, playerNation: NationId): void {
    this.state = this.createScenarioState(scenarioId, playerNation);
  }

  public addLog(nation: NationId | 'system', type: CombatLogEntry['type'], message: string): void {
    this.state.logs.unshift({ turn: this.state.turn, nation, type, message });
    if (this.state.logs.length > 70) this.state.logs.pop();
  }

  public recalcIncomes(state: GameState = this.state): void {
    (Object.keys(state.nations) as NationId[]).forEach((nid) => {
      const n = state.nations[nid];
      let money = 25;
      let ind = 10;
      let tech = 5;
      for (const t of state.tiles) {
        if (t.nation !== nid) continue;
        money += 3;
        if (t.isOilField) ind += 25;
        if (t.city) {
          money += t.city.level * 14 + (t.city.hasMarket ? 20 : 0) + (t.city.isCapital ? 25 : 0);
          ind += t.city.level * 7 + (t.city.hasFactory ? 18 : 0);
          tech += t.city.hasTechLab ? 12 : 3;
        }
      }
      const ecoMult = 1 + (n.techLevels.economy - 1) * 0.15;
      n.moneyIncome = Math.round(money * ecoMult);
      n.industryIncome = Math.round(ind * ecoMult);
      n.techIncome = tech;
    });
  }

  public getSelectedUnit(): Unit | undefined {
    if (!this.state.selectedUnitId) return undefined;
    return this.state.units.find((u) => u.id === this.state.selectedUnitId && u.hp > 0);
  }

  public moveUnit(unit: Unit, targetQ: number, targetR: number): boolean {
    if (unit.nation !== this.state.activeNation || this.state.winner) return false;
    const reachable = computeReachableHexes(this.state, unit);
    const cost = reachable.get(hexKey(targetQ, targetR));
    if (cost === undefined) return false;

    const tile = getTile(this.state, targetQ, targetR);
    if (!tile) return false;

    unit.q = targetQ;
    unit.r = targetR;
    unit.moveLeft = Math.max(0, Number((unit.moveLeft - cost).toFixed(2)));
    unit.entrenched = 0;

    const tpl = UNIT_TEMPLATES[unit.type];
    unit.isEmbarked = !tpl.isNaval && tile.terrain === 'sea';

    sound.playMove();

    // Capture territory & cities
    if (tpl.canCapture && tile.terrain !== 'sea' && tile.nation !== unit.nation) {
      const oldNation = tile.nation;
      tile.nation = unit.nation;

      // Also flip adjacent non-city hexes if capturing a city!
      if (tile.city) {
        sound.playCapture();
        tile.city.hp = Math.max(30, Math.round(tile.city.maxHp * 0.35));
        this.onVisualEvent?.({ type: 'capture', q: targetQ, r: targetR, text: `${tile.city.name} CAPTURED!`, color: '#ffd54f' });
        this.addLog(unit.nation, 'capture', `${this.state.nations[unit.nation].shortName} captured ${tile.city.name}!`);

        for (const n of getNeighbors(targetQ, targetR, this.state.width, this.state.height)) {
          const nt = getTile(this.state, n.q, n.r);
          if (nt && !nt.city && nt.terrain !== 'sea' && nt.nation === oldNation && !getUnitAt(this.state, nt.q, nt.r)) {
            nt.nation = unit.nation;
          }
        }
        this.checkNationDefeated(oldNation);
      }
      this.recalcIncomes();
      this.checkVictory();
    }

    updateFogOfWar(this.state);
    return true;
  }

  public attackHex(attacker: Unit, targetQ: number, targetR: number): boolean {
    if (attacker.nation !== this.state.activeNation || this.state.winner) return false;
    const attackables = getAttackableHexes(this.state, attacker);
    if (!attackables.some((c) => c.q === targetQ && c.r === targetR)) return false;

    const targetTile = getTile(this.state, targetQ, targetR);
    const defender = getUnitAt(this.state, targetQ, targetR);
    const result = executeCombat(this.state, attacker, { q: targetQ, r: targetR });

    sound.playCannon();
    this.onVisualEvent?.({ type: 'tracer', fromQ: attacker.q, fromR: attacker.r, q: targetQ, r: targetR });

    if (result.defenderLoss > 0) {
      this.onVisualEvent?.({ type: 'explosion', q: targetQ, r: targetR, text: `-${result.defenderLoss}`, color: '#ff5252' });
    } else if (result.cityDamage > 0) {
      this.onVisualEvent?.({ type: 'explosion', q: targetQ, r: targetR, text: `-${result.cityDamage} CITY`, color: '#ffb74d' });
    }

    for (const sp of result.splashHits) {
      this.onVisualEvent?.({ type: 'explosion', q: sp.q, r: sp.r, text: `-${sp.dmg}`, color: '#ff7043' });
    }

    if (result.attackerLoss > 0) {
      this.onVisualEvent?.({ type: 'text', q: attacker.q, r: attacker.r, text: `-${result.attackerLoss}`, color: '#ffb74d' });
    }

    const atkName = this.state.nations[attacker.nation].shortName;
    if (defender) {
      this.addLog(
        attacker.nation,
        'combat',
        `${atkName} ${attacker.name} hit ${defender.name} (-${result.defenderLoss} HP${result.defenderDestroyed ? ', DESTROYED' : ''}).`
      );
    } else if (targetTile?.city) {
      this.addLog(attacker.nation, 'combat', `${atkName} sieged ${targetTile.city.name} (-${result.cityDamage} City HP).`);
    }

    // Free generals from destroyed units
    for (const u of this.state.units) {
      if (u.hp <= 0 && u.generalId && this.state.generals[u.generalId]) {
        this.state.generals[u.generalId].assignedUnitId = null;
      }
    }
    this.state.units = this.state.units.filter((u) => u.hp > 0);
    if (this.state.selectedUnitId === attacker.id && attacker.hp <= 0) {
      this.state.selectedUnitId = null;
    }

    updateFogOfWar(this.state);
    this.checkVictory();
    return true;
  }

  public recruitUnit(type: UnitType, q: number, r: number, stackSize: number = 1): Unit | null {
    const nationId = this.state.activeNation;
    const nation = this.state.nations[nationId];
    const tile = getTile(this.state, q, r);
    if (!tile || tile.nation !== nationId || !tile.city) return null;
    if (getUnitAt(this.state, q, r)) return null;

    const tpl = UNIT_TEMPLATES[type];
    if (tpl.isNaval && tile.terrain !== 'port') return null;

    const mult = stackSize;
    const costM = tpl.costMoney * mult;
    const costI = tpl.costIndustry * mult;
    const costT = tpl.costTech * mult;
    if (nation.money < costM || nation.industry < costI || nation.tech < costT) return null;

    nation.money -= costM;
    nation.industry -= costI;
    nation.tech -= costT;

    const unit = createWC3Unit(type, nationId, q, r, stackSize, null);
    unit.moveLeft = 1;
    unit.hasAttacked = false;
    this.state.units.push(unit);
    sound.playCapture();
    this.addLog(nationId, 'system', `${nation.shortName} deployed ${unit.name} (${stackSize}x) in ${tile.city.name}.`);
    updateFogOfWar(this.state);
    return unit;
  }

  public buildCityFacility(q: number, r: number, facility: 'factory' | 'airport' | 'techlab' | 'market' | 'repair'): boolean {
    const nationId = this.state.activeNation;
    const nation = this.state.nations[nationId];
    const tile = getTile(this.state, q, r);
    if (!tile || tile.nation !== nationId || !tile.city) return false;

    const c = tile.city;
    if (facility === 'factory' && !c.hasFactory && nation.money >= 120) {
      nation.money -= 120;
      c.hasFactory = true;
    } else if (facility === 'airport' && !c.hasAirport && nation.money >= 140 && nation.industry >= 40) {
      nation.money -= 140;
      nation.industry -= 40;
      c.hasAirport = true;
    } else if (facility === 'techlab' && !c.hasTechLab && nation.money >= 130 && nation.industry >= 30) {
      nation.money -= 130;
      nation.industry -= 30;
      c.hasTechLab = true;
    } else if (facility === 'market' && !c.hasMarket && nation.money >= 100) {
      nation.money -= 100;
      c.hasMarket = true;
    } else if (facility === 'repair' && c.hp < c.maxHp && nation.money >= 60) {
      nation.money -= 60;
      c.hp = Math.min(c.maxHp, c.hp + 90);
    } else {
      return false;
    }

    sound.playCapture();
    this.recalcIncomes();
    this.addLog(nationId, 'system', `${nation.shortName} upgraded ${c.name} (${facility}).`);
    return true;
  }

  public executeAirMission(targetQ: number, targetR: number): boolean {
    const mission = this.state.activeAirMission;
    if (!mission) return false;
    const nationId = this.state.activeNation;
    const nation = this.state.nations[nationId];
    const info = AIR_STRIKE_COSTS[mission.type];
    const airBonus = 1 + (nation.techLevels.air - 1) * 0.15;

    if (hexDistance({ q: mission.sourceCityQ, r: mission.sourceCityR }, { q: targetQ, r: targetR }) > mission.range) {
      return false;
    }
    if (nation.money < info.money || nation.industry < info.industry || nation.tech < info.tech) {
      return false;
    }

    const tile = getTile(this.state, targetQ, targetR);
    if (!tile) return false;

    if (mission.type === 'paratroop') {
      if (tile.terrain === 'sea' || getUnitAt(this.state, targetQ, targetR)) return false;
      if (tile.city && tile.city.hp > 0 && tile.nation && areEnemies(this.state, nationId, tile.nation)) {
        return false;
      }
      nation.money -= info.money;
      nation.industry -= info.industry;
      nation.tech -= info.tech;
      const para = createWC3Unit('commando', nationId, targetQ, targetR, 1, null);
      para.moveLeft = 0;
      this.state.units.push(para);
      if (tile.nation !== nationId) tile.nation = nationId;
      sound.playCapture();
      this.onVisualEvent?.({ type: 'capture', q: targetQ, r: targetR, text: 'PARADROP!', color: '#81d4fa' });
      this.addLog(nationId, 'air', `${nation.shortName} dropped Paratroopers at (${targetQ},${targetR})!`);
      this.state.activeAirMission = null;
      this.recalcIncomes();
      updateFogOfWar(this.state);
      return true;
    }

    // Combat Air Strike
    const targetUnit = getUnitAt(this.state, targetQ, targetR);
    if (!targetUnit && !(tile.city && tile.nation && areEnemies(this.state, nationId, tile.nation))) {
      return false;
    }

    nation.money -= info.money;
    nation.industry -= info.industry;
    nation.tech -= info.tech;

    const aaMitigation = tile.city ? 1 - tile.city.aaLevel * 0.2 : 1;
    const unitDmg = Math.round(info.damage * airBonus * aaMitigation);
    const cityDmg = Math.round(info.cityDamage * airBonus * aaMitigation);

    if (targetUnit && areEnemies(this.state, nationId, targetUnit.nation)) {
      targetUnit.hp = Math.max(0, targetUnit.hp - unitDmg);
      this.onVisualEvent?.({ type: 'explosion', q: targetQ, r: targetR, text: `-${unitDmg} AIR`, color: '#ff7043' });
    }
    if (tile.city && tile.city.hp > 0 && tile.nation && areEnemies(this.state, nationId, tile.nation)) {
      tile.city.hp = Math.max(0, tile.city.hp - cityDmg);
      this.onVisualEvent?.({ type: 'explosion', q: targetQ, r: targetR, text: `-${cityDmg} CITY`, color: '#ffb74d' });
    }

    sound.playCannon();
    this.state.units = this.state.units.filter((u) => u.hp > 0);
    this.addLog(nationId, 'air', `${nation.shortName} launched ${info.name} on (${targetQ},${targetR}).`);
    this.state.activeAirMission = null;
    updateFogOfWar(this.state);
    this.checkVictory();
    return true;
  }

  public assignGeneral(generalId: string, unitId: string): boolean {
    const gen = this.state.generals[generalId];
    const unit = this.state.units.find((u) => u.id === unitId && u.hp > 0);
    if (!gen || !unit || unit.nation !== this.state.activeNation) return false;
    if (gen.assignedUnitId) return false;

    const nation = this.state.nations[this.state.activeNation];
    if (nation.money < gen.costMoney) return false;

    nation.money -= gen.costMoney;
    if (unit.generalId && this.state.generals[unit.generalId]) {
      this.state.generals[unit.generalId].assignedUnitId = null;
    }
    unit.generalId = gen.id;
    gen.assignedUnitId = unit.id;
    sound.playCapture();
    this.addLog(unit.nation, 'system', `General ${gen.name} took command of ${unit.name}!`);
    return true;
  }

  public upgradeTech(cat: TechCategory): boolean {
    const nation = this.state.nations[this.state.activeNation];
    const currLvl = nation.techLevels[cat];
    if (currLvl >= 5) return false;
    const cost = TECH_UPGRADE_INFO[cat].baseCost * currLvl;
    if (nation.tech < cost) return false;

    nation.tech -= cost;
    nation.techLevels[cat] += 1;
    sound.playCapture();
    this.recalcIncomes();
    this.addLog(nation.id, 'tech', `${nation.shortName} researched ${TECH_UPGRADE_INFO[cat].label} Lv.${currLvl + 1}.`);
    return true;
  }

  public declareWarOn(targetNation: NationId): boolean {
    const player = this.state.nations[this.state.playerNation];
    const target = this.state.nations[targetNation];
    if (!target || target.faction !== 'neutral') return false;
    target.faction = player.faction === 'allies' ? 'axis' : 'allies';
    sound.playCannon();
    this.addLog(player.id, 'diplomacy', `${player.name} declared war on ${target.name}!`);
    return true;
  }

  public sendAidTo(targetNation: NationId): boolean {
    const player = this.state.nations[this.state.playerNation];
    const target = this.state.nations[targetNation];
    if (!target || target.faction !== player.faction || player.money < 100) return false;
    player.money -= 100;
    target.money += 100;
    sound.playClick();
    this.addLog(player.id, 'diplomacy', `${player.shortName} sent $100 war aid to ${target.shortName}.`);
    return true;
  }

  public startNationTurn(nationId: NationId): void {
    this.state.activeNation = nationId;
    this.state.selectedUnitId = null;
    this.state.activeAirMission = null;

    if (nationId === this.state.playerNation) {
      this.state.turn += 1;
      for (const t of this.state.tiles) {
        if (t.reconRevealTurns > 0) t.reconRevealTurns -= 1;
      }
      if (Math.random() < 0.15) {
        const w: WeatherType[] = ['clear', 'clear', 'rain', 'fog'];
        this.state.weather = w[Math.floor(Math.random() * w.length)];
      }
    }

    const nation = this.state.nations[nationId];
    if (nation.defeated) return;

    this.recalcIncomes();
    nation.money += nation.moneyIncome;
    nation.industry += nation.industryIncome;
    nation.tech += nation.techIncome;

    for (const u of this.state.units) {
      if (u.nation !== nationId) continue;
      const tpl = UNIT_TEMPLATES[u.type];
      u.moveLeft = tpl.movePoints;
      u.hasAttacked = false;
      // Heal slightly in friendly city
      const tile = getTile(this.state, u.q, u.r);
      if (tile?.city && tile.nation === nationId && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + 15);
      }
    }

    updateFogOfWar(this.state);
    this.checkVictory();
  }

  private checkNationDefeated(nationId: NationId | null) {
    if (!nationId) return;
    const hasCities = this.state.tiles.some((t) => t.nation === nationId && t.city);
    if (!hasCities) {
      this.state.nations[nationId].defeated = true;
      this.addLog('system', 'diplomacy', `${this.state.nations[nationId].name} has capitulated!`);
    }
  }

  public checkVictory(): void {
    if (this.state.winner) return;
    const alliesCities = this.state.tiles.filter((t) => t.city && t.nation && this.state.nations[t.nation].faction === 'allies').length;
    const axisCities = this.state.tiles.filter((t) => t.city && t.nation && this.state.nations[t.nation].faction === 'axis').length;

    if (axisCities === 0) {
      this.state.winner = 'allies';
      this.state.winReason = 'All Axis cities have fallen! Allies achieve Total Victory!';
    } else if (alliesCities === 0) {
      this.state.winner = 'axis';
      this.state.winReason = 'All Allied cities have fallen! Axis achieve Total Victory!';
    }
  }

  public getReachableForSelected(): Map<string, number> {
    const u = this.getSelectedUnit();
    if (!u || u.nation !== this.state.playerNation) return new Map();
    return computeReachableHexes(this.state, u);
  }

  public getAttackablesForSelected(): HexCoord[] {
    const u = this.getSelectedUnit();
    if (!u || u.nation !== this.state.playerNation) return [];
    return getAttackableHexes(this.state, u);
  }

  public getCombatPreview(q: number, r: number) {
    const atk = this.getSelectedUnit();
    if (!atk || atk.nation !== this.state.playerNation) return null;
    const attackables = getAttackableHexes(this.state, atk);
    if (!attackables.some((c) => c.q === q && c.r === r)) return null;
    return calculateCombatPreview(this.state, atk, { q, r });
  }

  public saveToLocalStorage(): void {
    localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
  }

  public loadFromLocalStorage(): boolean {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as GameState;
      if (parsed?.tiles && parsed?.nations) {
        this.state = parsed;
        updateFogOfWar(this.state);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }
}
