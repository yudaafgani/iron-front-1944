import { TERRAIN_DATA } from '../data/terrain';
import { UNIT_TEMPLATES } from '../data/units';
import type { CombatModifiers, CombatPreview, GameState, HexCoord, Unit } from '../types/game';
import { getNeighbors, getTile, getUnitAt, hexDistance } from './hexMath';

export interface CombatResult {
  attackerLoss: number;
  defenderLoss: number;
  defenderMoraleLoss: number;
  defenderRetreatedTo: HexCoord | null;
  defenderDestroyed: boolean;
  attackerDestroyed: boolean;
  overrun: boolean;
}

export function getVeterancyLevel(xp: number): number {
  if (xp >= 220) return 3;
  if (xp >= 120) return 2;
  if (xp >= 50) return 1;
  return 0;
}

export function calculateCombatPreview(
  state: GameState,
  attacker: Unit,
  defender: Unit
): CombatPreview {
  const atkTpl = UNIT_TEMPLATES[attacker.type];
  const defTpl = UNIT_TEMPLATES[defender.type];
  const defTile = getTile(state, defender.q, defender.r);
  const atkTile = getTile(state, attacker.q, attacker.r);
  const dist = hexDistance(attacker, defender);

  const summaryNotes: string[] = [];

  // Base attack power depending on whether defender is armored
  let baseAttack = defTpl.isArmored ? atkTpl.hardAttack : atkTpl.softAttack;

  // Armor vs Penetration
  let armorRatio = 1.0;
  if (defTpl.isArmored) {
    if (atkTpl.penetration >= defTpl.armor) {
      armorRatio = 1.0 + Math.min(0.25, (atkTpl.penetration - defTpl.armor) * 0.01);
    } else {
      armorRatio = Math.max(0.35, atkTpl.penetration / Math.max(1, defTpl.armor));
      summaryNotes.push(`Heavy Armor deflects fire (${Math.round(armorRatio * 100)}% pen)`);
    }
  }

  // Attacker HP & Morale scaling
  const atkStrengthFactor = 0.4 + 0.6 * (attacker.hp / attacker.maxHp);
  const atkMoraleFactor = attacker.suppressed ? 0.65 : 0.8 + 0.25 * (attacker.morale / attacker.maxMorale);

  // Veterancy
  const atkVet = getVeterancyLevel(attacker.xp);
  const defVet = getVeterancyLevel(defender.xp);
  const veterancyBonus = atkVet * 0.08;
  if (atkVet > 0) summaryNotes.push(`Veterancy +${atkVet * 8}%`);

  // Combined Arms & Flanking (check friendly units adjacent to defender)
  const neighbors = getNeighbors(defender.q, defender.r, state.width, state.height);
  const adjacentFriendlies: Unit[] = [];
  const distinctTypes = new Set<string>([attacker.type]);

  for (const n of neighbors) {
    const u = getUnitAt(state, n.q, n.r);
    if (u && u.faction === attacker.faction && u.id !== attacker.id) {
      adjacentFriendlies.push(u);
      distinctTypes.add(u.type);
    }
  }

  const flankingBonus = Math.min(0.36, adjacentFriendlies.length * 0.12);
  if (flankingBonus > 0) {
    summaryNotes.push(`Flanking +${Math.round(flankingBonus * 100)}%`);
  }

  const combinedArmsBonus = Math.min(0.3, (distinctTypes.size - 1) * 0.15);
  if (combinedArmsBonus > 0) {
    summaryNotes.push(`Combined Arms +${Math.round(combinedArmsBonus * 100)}%`);
  }

  // Terrain & Fortification Defense
  let terrainDefense = defTile ? TERRAIN_DATA[defTile.terrain].defenseBonus : 0;
  if (defTile && defTile.fortification > 0) {
    terrainDefense += defTile.fortification * 15;
  }
  const entrenchBonus = defender.entrenched * 15;
  if (terrainDefense > 0) summaryNotes.push(`Terrain Def +${terrainDefense}%`);
  if (entrenchBonus > 0) summaryNotes.push(`Entrenched +${entrenchBonus}%`);

  // Engineer bonus vs entrenched/urban
  let engineerBonus = 0;
  if (attacker.type === 'engineer' && (defender.entrenched > 0 || defTile?.terrain === 'urban')) {
    engineerBonus = 0.3;
    summaryNotes.push(`Engineer Assault +30%`);
  }

  // Supply penalty
  let supplyPenalty = 0;
  if (attacker.supplyStatus === 'low') supplyPenalty += 0.15;
  if (attacker.supplyStatus === 'cut_off') {
    supplyPenalty += 0.35;
    summaryNotes.push(`Attacker Cut Off -35%`);
  }

  let defSupplyPenalty = 0;
  if (defender.supplyStatus === 'cut_off') {
    defSupplyPenalty = 0.25;
    summaryNotes.push(`Defender Encircled (+25% dmg)`);
  }

  // Weather modifier
  let weatherModifier = 1.0;
  if (state.weather === 'rain' && attacker.type === 'artillery') {
    weatherModifier = 0.85;
  } else if (state.weather === 'fog' && dist > 1) {
    weatherModifier = 0.8;
  }

  // Total Attack Damage Calculation
  const totalAttackMult =
    (1 + flankingBonus + combinedArmsBonus + veterancyBonus + engineerBonus + defSupplyPenalty - supplyPenalty) *
    atkStrengthFactor *
    atkMoraleFactor *
    armorRatio *
    weatherModifier;

  const effectiveDefense = Math.max(
    0.35,
    1 + (terrainDefense + entrenchBonus + defVet * 6) / 100 - (attacker.type === 'artillery' ? 0.25 : 0)
  );

  const rawDefenderLoss = (baseAttack * totalAttackMult * 0.72) / effectiveDefense;
  const expectedDefenderLoss = Math.max(4, Math.min(defender.hp, Math.round(rawDefenderLoss)));

  // Morale loss
  const moraleMult = attacker.type === 'artillery' ? 1.65 : 1.0;
  const expectedDefenderMoraleLoss = Math.min(
    defender.morale,
    Math.round((expectedDefenderLoss * 0.8 + 8) * moraleMult)
  );

  // Counter-fire calculation
  const isCounterFireBlocked =
    dist > 1 ||
    defTpl.attackRange < dist ||
    defender.ammo <= 0 ||
    defender.suppressed ||
    expectedDefenderLoss >= defender.hp;

  let expectedAttackerLoss = 0;
  if (!isCounterFireBlocked) {
    const defStrengthFactor = 0.35 + 0.65 * ((defender.hp - expectedDefenderLoss * 0.4) / defender.maxHp);
    let counterAttack = atkTpl.isArmored ? defTpl.hardAttack : defTpl.softAttack;
    if (defender.type === 'anti_tank' && atkTpl.isArmored) {
      counterAttack *= 1.25;
      summaryNotes.push(`AT Ambush Counter-fire!`);
    }
    const atkTerrainDef = atkTile ? TERRAIN_DATA[atkTile.terrain].defenseBonus : 0;
    const atkEffectiveDef = Math.max(0.5, 1 + atkTerrainDef / 100 + (atkTpl.isArmored ? 0.2 : 0));
    const rawCounter = (counterAttack * defStrengthFactor * 0.48) / atkEffectiveDef;
    expectedAttackerLoss = Math.max(2, Math.min(attacker.hp, Math.round(rawCounter)));
  } else if (dist > 1) {
    summaryNotes.push(`Indirect Fire (No Counter-fire)`);
  }

  const modifiers: CombatModifiers = {
    terrainDefense,
    entrenchBonus,
    combinedArmsBonus,
    flankingBonus,
    supplyPenalty,
    moraleModifier: atkMoraleFactor,
    armorRatio,
    weatherModifier,
    veterancyBonus,
    isCounterFireBlocked,
  };

  return {
    attackerId: attacker.id,
    defenderId: defender.id,
    expectedAttackerLoss,
    expectedDefenderLoss,
    expectedDefenderMoraleLoss,
    canRetreat: defender.morale - expectedDefenderMoraleLoss < 25,
    modifiers,
    summaryNotes,
  };
}

export function executeCombat(
  state: GameState,
  attacker: Unit,
  defender: Unit
): CombatResult {
  const preview = calculateCombatPreview(state, attacker, defender);

  // Slight tactical variance (+/- 10%)
  const variance = 0.9 + Math.random() * 0.2;
  const defenderLoss = Math.min(defender.hp, Math.max(3, Math.round(preview.expectedDefenderLoss * variance)));
  const attackerLoss = preview.modifiers.isCounterFireBlocked
    ? 0
    : Math.min(attacker.hp, Math.max(1, Math.round(preview.expectedAttackerLoss * (0.9 + Math.random() * 0.2))));

  const defenderMoraleLoss = Math.min(defender.morale, preview.expectedDefenderMoraleLoss);

  // Apply ammo & attack state
  attacker.ammo = Math.max(0, attacker.ammo - 1);
  attacker.hasAttacked = true;
  attacker.entrenched = 0; // Attacking breaks entrenchment

  if (!preview.modifiers.isCounterFireBlocked && defender.ammo > 0) {
    defender.ammo = Math.max(0, defender.ammo - 1);
  }

  defender.hp = Math.max(0, defender.hp - defenderLoss);
  defender.morale = Math.max(0, defender.morale - defenderMoraleLoss);
  attacker.hp = Math.max(0, attacker.hp - attackerLoss);

  if (attacker.type === 'artillery' || defenderMoraleLoss >= 25) {
    defender.suppressed = true;
  }

  // XP Gain
  attacker.xp = Math.min(300, attacker.xp + Math.round(defenderLoss * 0.8 + 10));
  if (defender.hp > 0) {
    defender.xp = Math.min(300, defender.xp + Math.round(attackerLoss * 0.6 + 8));
  }

  let defenderRetreatedTo: HexCoord | null = null;
  let overrun = false;

  // Check retreat if defender survived with low morale
  if (defender.hp > 0 && defender.morale < 25) {
    const defTpl = UNIT_TEMPLATES[defender.type];
    const neighbors = getNeighbors(defender.q, defender.r, state.width, state.height);
    // Prefer hexes further from attacker
    const candidates = neighbors
      .filter((n) => {
        const t = getTile(state, n.q, n.r);
        if (!t) return false;
        if (TERRAIN_DATA[t.terrain].moveCost[defTpl.movementClass] >= 99) return false;
        return !getUnitAt(state, n.q, n.r);
      })
      .sort((a, b) => hexDistance(b, attacker) - hexDistance(a, attacker));

    if (candidates.length > 0 && hexDistance(candidates[0], attacker) > hexDistance(defender, attacker)) {
      defender.q = candidates[0].q;
      defender.r = candidates[0].r;
      defender.entrenched = 0;
      defenderRetreatedTo = candidates[0];
    } else {
      // Surrounded / cannot retreat -> Overrun extra damage!
      const extraDmg = Math.min(defender.hp, Math.round(defender.hp * 0.4));
      defender.hp = Math.max(0, defender.hp - extraDmg);
      overrun = true;
    }
  }

  const defenderDestroyed = defender.hp <= 0;
  const attackerDestroyed = attacker.hp <= 0;

  return {
    attackerLoss,
    defenderLoss,
    defenderMoraleLoss,
    defenderRetreatedTo,
    defenderDestroyed,
    attackerDestroyed,
    overrun,
  };
}
