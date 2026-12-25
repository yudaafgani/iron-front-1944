import { UNIT_TEMPLATES } from '../data/units';
import type { HexCoord, NationId, UnitType } from '../types/game';
import { calculateCombatPreview } from './combat';
import { GameEngine } from './gameEngine';
import {
  areEnemies,
  computeReachableHexes,
  getAttackableHexes,
  getTile,
  getUnitAt,
  hexDistance,
  parseHexKey,
} from './hexMath';

export async function runAITurnForNation(
  engine: GameEngine,
  nationId: NationId,
  onStepRender: () => void
): Promise<void> {
  const state = engine.state;
  const nation = state.nations[nationId];
  if (nation.defeated || nation.faction === 'neutral' || state.winner) return;

  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const aiUnits = state.units.filter((u) => u.nation === nationId && u.hp > 0);
  const enemyCities = state.tiles.filter(
    (t) => t.city && t.nation && areEnemies(state, nationId, t.nation)
  );
  const enemyUnits = state.units.filter(
    (u) => u.hp > 0 && areEnemies(state, nationId, u.nation)
  );

  for (const unit of aiUnits) {
    if (unit.hp <= 0 || state.winner) continue;
    const tpl = UNIT_TEMPLATES[unit.type];

    // Attack immediately if in range
    const preTargets = getAttackableHexes(state, unit);
    if (preTargets.length > 0 && tpl.category === 'artillery') {
      const best = pickBestTarget(engine, unit, preTargets);
      if (best) {
        engine.attackHex(unit, best.q, best.r);
        onStepRender();
        await delay(80);
        continue;
      }
    }

    // Move toward nearest enemy city or enemy unit
    let goal: HexCoord | null = null;
    if (enemyCities.length > 0) {
      const sorted = [...enemyCities].sort((a, b) => hexDistance(unit, a) - hexDistance(unit, b));
      goal = { q: sorted[0].q, r: sorted[0].r };
    } else if (enemyUnits.length > 0) {
      const sorted = [...enemyUnits].sort((a, b) => hexDistance(unit, a) - hexDistance(unit, b));
      goal = { q: sorted[0].q, r: sorted[0].r };
    }

    if (goal) {
      const reachable = computeReachableHexes(state, unit);
      let bestMove: HexCoord | null = null;
      let bestScore = -9999;

      for (const [k] of reachable) {
        const c = parseHexKey(k);
        const t = getTile(state, c.q, c.r);
        if (!t) continue;
        let score = -hexDistance(c, goal) * 10;
        if (t.city && t.nation && areEnemies(state, nationId, t.nation)) score += 100;
        if (tpl.isNaval && t.terrain !== 'sea' && t.terrain !== 'port') continue;
        if (score > bestScore) {
          bestScore = score;
          bestMove = c;
        }
      }

      if (bestMove && (bestMove.q !== unit.q || bestMove.r !== unit.r)) {
        engine.moveUnit(unit, bestMove.q, bestMove.r);
        onStepRender();
        await delay(60);
      }
    }

    const postTargets = getAttackableHexes(state, unit);
    if (postTargets.length > 0) {
      const best = pickBestTarget(engine, unit, postTargets);
      if (best) {
        engine.attackHex(unit, best.q, best.r);
        onStepRender();
        await delay(80);
      }
    }
  }

  // Recruit at empty friendly cities
  const emptyCities = state.tiles.filter(
    (t) => t.nation === nationId && t.city && !getUnitAt(state, t.q, t.r)
  );
  for (const c of emptyCities.slice(0, 2)) {
    let pick: UnitType = 'infantry';
    if (nation.money >= 260 && nation.industry >= 140 && nation.tech >= 35) pick = 'heavy_tank';
    else if (nation.money >= 170 && nation.industry >= 85 && nation.tech >= 15) pick = 'medium_tank';
    else if (nation.money >= 150 && nation.industry >= 75 && nation.tech >= 15 && Math.random() < 0.4) pick = 'field_artillery';

    if (engine.recruitUnit(pick, c.q, c.r, 1)) {
      onStepRender();
      await delay(60);
    }
  }
}

function pickBestTarget(engine: GameEngine, unit: ReturnType<typeof getUnitAt> & object, targets: HexCoord[]): HexCoord | null {
  let best: HexCoord | null = null;
  let bestScore = -9999;
  for (const t of targets) {
    const p = calculateCombatPreview(engine.state, unit, t);
    const score = p.expectedDefenderLoss * 2 + p.expectedCityDamage * 1.5 - p.expectedAttackerLoss;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}
