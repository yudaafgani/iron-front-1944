import { UNIT_TEMPLATES } from '../data/units';
import type { Faction, HexCoord, Unit, UnitType } from '../types/game';
import { calculateCombatPreview } from './combat';
import { GameEngine } from './gameEngine';
import {
  computeReachableHexes,
  getAttackableHexes,
  getTile,
  getUnitAt,
  hexDistance,
  parseHexKey,
} from './hexMath';

/**
 * Tactical AI controller for the non-player faction.
 * Executes artillery suppression, objective capture, combined-arms attacks,
 * supply truck positioning, and recruitment.
 */
export async function runAITurn(
  engine: GameEngine,
  onStepRender: () => void
): Promise<void> {
  const state = engine.state;
  const aiFaction: Faction = state.activeFaction;
  const enemyFaction: Faction = aiFaction === 'allies' ? 'axis' : 'allies';

  const delay = (ms: number) => new Promise((res) => setTimeout(res, ms));

  // 1. Use AI Doctrines if resources allow
  const res = state.resources[aiFaction];
  if (res.commandPoints >= 3 && res.munitions >= 45) {
    // Find best enemy target for artillery barrage
    const enemies = state.units.filter((u) => u.faction === enemyFaction && u.hp > 0);
    if (enemies.length > 0) {
      let bestTarget: Unit | null = null;
      let bestScore = -1;
      for (const e of enemies) {
        const clusterCount = enemies.filter((o) => hexDistance(e, o) <= 1).length;
        const score = clusterCount * 20 + (e.entrenched * 10) + (UNIT_TEMPLATES[e.type].isArmored ? 10 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestTarget = e;
        }
      }
      if (bestTarget && bestScore >= 25) {
        engine.executeDoctrine('artillery_barrage', { q: bestTarget.q, r: bestTarget.r });
        onStepRender();
        await delay(260);
      }
    }
  }

  // 2. Order units: Artillery first (suppress), then Infantry/Paras (capture), then Armor/AT, then Support
  const priorityOrder: Record<UnitType, number> = {
    artillery: 1,
    anti_air: 2,
    paratrooper: 3,
    infantry: 4,
    engineer: 5,
    heavy_tank: 6,
    medium_tank: 7,
    anti_tank: 8,
    recon: 9,
    supply_truck: 10,
  };

  const aiUnits = state.units
    .filter((u) => u.faction === aiFaction && u.hp > 0)
    .sort((a, b) => priorityOrder[a.type] - priorityOrder[b.type]);

  for (const unit of aiUnits) {
    if (unit.hp <= 0 || state.winner) continue;
    const tpl = UNIT_TEMPLATES[unit.type];

    // Resupply if low on ammo/fuel and in supply
    if (
      unit.supplyStatus !== 'cut_off' &&
      ((tpl.maxAmmo > 0 && unit.ammo <= 1) || (tpl.maxFuel > 0 && unit.fuel <= 2))
    ) {
      engine.resupplyUnit(unit);
      onStepRender();
      await delay(120);
      continue;
    }

    // Reinforce if heavily damaged and safe
    if (unit.hp < tpl.maxHp * 0.45 && unit.supplyStatus === 'supplied') {
      if (engine.reinforceUnit(unit)) {
        onStepRender();
        await delay(120);
        continue;
      }
    }

    // Supply truck moves toward cut-off or low-supply friendly armor/infantry
    if (unit.type === 'supply_truck') {
      const needy = state.units.filter(
        (u) => u.faction === aiFaction && u.hp > 0 && u.type !== 'supply_truck' && u.supplyStatus !== 'supplied'
      );
      if (needy.length > 0) {
        const target = needy[0];
        const reachable = computeReachableHexes(state, unit);
        let bestHex: HexCoord | null = null;
        let bestDist = hexDistance(unit, target);
        for (const [k] of reachable.costs) {
          const c = parseHexKey(k);
          const d = hexDistance(c, target);
          if (d < bestDist) {
            bestDist = d;
            bestHex = c;
          }
        }
        if (bestHex) {
          engine.moveUnit(unit, bestHex.q, bestHex.r);
          onStepRender();
          await delay(120);
        }
      }
      continue;
    }

    // Check if can attack right now before moving (especially artillery or entrenched AT)
    const immediateTargets = getAttackableHexes(state, unit);
    if (immediateTargets.length > 0 && (unit.type === 'artillery' || unit.entrenched > 0)) {
      const best = pickBestTarget(engine, unit, immediateTargets);
      if (best) {
        const def = getUnitAt(state, best.q, best.r);
        if (def) {
          engine.attackUnit(unit, def);
          onStepRender();
          await delay(220);
          continue;
        }
      }
    }

    // Find strategic goal hex: enemy/neutral VP, or nearest enemy unit
    const goalHex = findGoalForUnit(engine, unit, aiFaction, enemyFaction);
    if (goalHex) {
      const reachable = computeReachableHexes(state, unit);
      let bestMove: HexCoord | null = null;
      let bestScore = -9999;

      for (const [k] of reachable.costs) {
        const c = parseHexKey(k);
        const tile = getTile(state, c.q, c.r);
        if (!tile) continue;

        let score = -hexDistance(c, goalHex) * 12;

        // Bonus for capturing unowned VP/Hub
        if (tpl.canCapture && tile.owner !== aiFaction && tile.isVictoryPoint) score += 60;
        if (tpl.canCapture && tile.owner !== aiFaction && tile.isSupplyHub) score += 35;

        // Terrain preference
        if (!tpl.isArmored && (tile.terrain === 'forest' || tile.terrain === 'urban')) score += 8;
        if (tpl.isArmored && (tile.terrain === 'plains' || tile.terrain === 'road')) score += 5;

        // Artillery prefers staying at range 2-3 from enemies
        if (unit.type === 'artillery') {
          const minEnemyDist = Math.min(
            ...state.units
              .filter((e) => e.faction === enemyFaction && e.hp > 0)
              .map((e) => hexDistance(c, e))
          );
          if (minEnemyDist === 1) score -= 40;
          if (minEnemyDist >= 2 && minEnemyDist <= 3) score += 25;
        }

        if (score > bestScore) {
          bestScore = score;
          bestMove = c;
        }
      }

      if (bestMove && (bestMove.q !== unit.q || bestMove.r !== unit.r)) {
        engine.moveUnit(unit, bestMove.q, bestMove.r);
        onStepRender();
        await delay(150);
      }
    }

    // Attack after moving if possible
    const postMoveTargets = getAttackableHexes(state, unit);
    if (postMoveTargets.length > 0) {
      const best = pickBestTarget(engine, unit, postMoveTargets);
      if (best) {
        const def = getUnitAt(state, best.q, best.r);
        if (def) {
          const preview = calculateCombatPreview(state, unit, def);
          // Only attack if favorable or artillery or enemy is very weak
          if (
            unit.type === 'artillery' ||
            preview.expectedDefenderLoss >= preview.expectedAttackerLoss * 0.75 ||
            def.hp <= 30
          ) {
            engine.attackUnit(unit, def);
            onStepRender();
            await delay(220);
          }
        }
      }
    }

    // Dig in if infantry didn't move/attack
    if (unit.moveLeft >= 1 && !tpl.isArmored && unit.entrenched < 2) {
      engine.entrenchUnit(unit);
    }
  }

  // 3. Recruit reinforcements at controlled factories/hubs
  const spawnTiles = state.tiles.filter(
    (t) => t.owner === aiFaction && (t.isFactory || t.isSupplyHub) && !getUnitAt(state, t.q, t.r)
  );
  for (const spawn of spawnTiles) {
    const aiRes = state.resources[aiFaction];
    let choice: UnitType | null = null;
    if (aiRes.manpower >= 90 && aiRes.munitions >= 140 && aiRes.fuel >= 95 && Math.random() < 0.4) {
      choice = 'heavy_tank';
    } else if (aiRes.manpower >= 70 && aiRes.munitions >= 90 && aiRes.fuel >= 60) {
      choice = 'medium_tank';
    } else if (aiRes.manpower >= 80 && aiRes.munitions >= 30) {
      choice = 'infantry';
    }
    if (choice) {
      engine.recruitUnit(choice, spawn.q, spawn.r);
      onStepRender();
      await delay(140);
    }
  }
}

function pickBestTarget(engine: GameEngine, attacker: Unit, targets: HexCoord[]): HexCoord | null {
  let best: HexCoord | null = null;
  let bestScore = -9999;
  for (const t of targets) {
    const def = getUnitAt(engine.state, t.q, t.r);
    if (!def) continue;
    const preview = calculateCombatPreview(engine.state, attacker, def);
    let score = preview.expectedDefenderLoss * 2 - preview.expectedAttackerLoss * 1.4;
    if (preview.expectedDefenderLoss >= def.hp) score += 50; // Kill bonus
    if (def.supplyStatus === 'cut_off') score += 20;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

function findGoalForUnit(
  engine: GameEngine,
  unit: Unit,
  aiFaction: Faction,
  enemyFaction: Faction
): HexCoord | null {
  const tpl = UNIT_TEMPLATES[unit.type];
  const state = engine.state;

  // If unit can capture, prioritize unowned VPs
  if (tpl.canCapture) {
    const vps = state.tiles
      .filter((t) => t.isVictoryPoint && t.owner !== aiFaction)
      .sort((a, b) => hexDistance(unit, a) - hexDistance(unit, b));
    if (vps.length > 0) return { q: vps[0].q, r: vps[0].r };
  }

  // Otherwise target nearest enemy unit
  const enemies = state.units
    .filter((u) => u.faction === enemyFaction && u.hp > 0)
    .sort((a, b) => hexDistance(unit, a) - hexDistance(unit, b));
  if (enemies.length > 0) return { q: enemies[0].q, r: enemies[0].r };

  return null;
}
