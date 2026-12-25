import { TERRAIN_DATA } from '../data/terrain';
import { UNIT_TEMPLATES } from '../data/units';
import type { CombatPreview, GameState, HexCoord, Unit } from '../types/game';
import { areEnemies, getNeighbors, getTile, getUnitAt, hexDistance } from './hexMath';

export interface CombatResult {
  attackerLoss: number;
  defenderLoss: number;
  cityDamage: number;
  splashHits: { q: number; r: number; dmg: number }[];
  defenderDestroyed: boolean;
  attackerDestroyed: boolean;
}

export function calculateCombatPreview(
  state: GameState,
  attacker: Unit,
  targetCoord: HexCoord
): CombatPreview {
  const atkTpl = UNIT_TEMPLATES[attacker.type];
  const atkNation = state.nations[attacker.nation];
  const defender = getUnitAt(state, targetCoord.q, targetCoord.r) || null;
  const targetTile = getTile(state, targetCoord.q, targetCoord.r);
  const dist = hexDistance(attacker, targetCoord);

  const summaryNotes: string[] = [];

  // Tech bonus
  const techLvl = atkNation.techLevels[atkTpl.category] || 1;
  let attackMult = 1 + (techLvl - 1) * 0.1;

  // General stars & skills
  const gen = attacker.generalId ? state.generals[attacker.generalId] : null;
  if (gen) {
    let stars = 0;
    if (atkTpl.category === 'infantry') stars = gen.infantryStars;
    else if (atkTpl.category === 'armor') stars = gen.armorStars;
    else if (atkTpl.category === 'artillery') stars = gen.artilleryStars;
    else if (atkTpl.category === 'naval') stars = gen.navalStars;

    attackMult += stars * 0.08;
    summaryNotes.push(`Gen. ${gen.name} (+${stars * 8}%)`);

    if (gen.skill === 'panzer_leader' && atkTpl.category === 'armor') {
      attackMult += 0.25;
      summaryNotes.push(`Panzer Leader +25%`);
    } else if (gen.skill === 'artillery_barrage' && atkTpl.category === 'artillery') {
      attackMult += 0.25;
      summaryNotes.push(`Artillery Barrage +25%`);
    } else if (gen.skill === 'infantry_leader' && atkTpl.category === 'infantry') {
      attackMult += 0.25;
      summaryNotes.push(`Infantry Leader +25%`);
    } else if (gen.skill === 'tide_of_iron' && attacker.hp > attacker.maxHp * 0.5) {
      attackMult += 0.2;
      summaryNotes.push(`Tide of Iron +20%`);
    }
  }

  // Embarked penalty
  if (attacker.isEmbarked) {
    attackMult *= 0.55;
    summaryNotes.push(`Embarked Penalty -45%`);
  }

  // Strength scaling
  const strengthScale = 0.45 + 0.55 * (attacker.hp / attacker.maxHp);
  attackMult *= strengthScale;

  let expectedDefenderLoss = 0;
  let expectedCityDamage = 0;
  let expectedAttackerLoss = 0;
  let isCounterFireBlocked = dist > 1 || atkTpl.category === 'artillery';

  if (gen && gen.skill === 'blitzkrieg') {
    summaryNotes.push(`Blitzkrieg (50% no counter)`);
  }

  if (defender) {
    const defTpl = UNIT_TEMPLATES[defender.type];
    let baseAtk = defTpl.isArmored ? atkTpl.hardAttack : atkTpl.softAttack;
    if (defender.isEmbarked) {
      baseAtk *= 1.5;
      summaryNotes.push(`Target Embarked (+50% dmg)`);
    }

    let armorRatio = 1.0;
    if (defTpl.isArmored && !defender.isEmbarked) {
      if (atkTpl.penetration < defTpl.armor) {
        armorRatio = Math.max(0.4, atkTpl.penetration / Math.max(1, defTpl.armor));
      }
    }

    const terrainDef = targetTile ? TERRAIN_DATA[targetTile.terrain].defenseBonus : 0;
    const defMult = Math.max(0.5, 1 + terrainDef / 100);
    expectedDefenderLoss = Math.max(6, Math.round((baseAtk * attackMult * armorRatio * 0.78) / defMult));
    expectedDefenderLoss = Math.min(defender.hp, expectedDefenderLoss);

    // City also takes collateral siege damage
    if (targetTile?.city && targetTile.city.hp > 0) {
      expectedCityDamage = Math.round(expectedDefenderLoss * 0.45);
    }

    // Counter-attack
    if (!isCounterFireBlocked && defTpl.attackRange >= dist && expectedDefenderLoss < defender.hp) {
      const defStrength = 0.4 + 0.6 * ((defender.hp - expectedDefenderLoss * 0.35) / defender.maxHp);
      const counterBase = atkTpl.isArmored ? defTpl.hardAttack : defTpl.softAttack;
      expectedAttackerLoss = Math.max(3, Math.round(counterBase * defStrength * 0.42));
      expectedAttackerLoss = Math.min(attacker.hp, expectedAttackerLoss);
    }
  } else if (targetTile?.city && targetTile.city.hp > 0) {
    // Direct siege on undefended city
    const baseSiege = atkTpl.category === 'artillery' ? atkTpl.softAttack * 1.35 : atkTpl.softAttack;
    expectedCityDamage = Math.min(targetTile.city.hp, Math.max(12, Math.round(baseSiege * attackMult * 0.9)));
    isCounterFireBlocked = dist > 1 || atkTpl.category === 'artillery';
    if (!isCounterFireBlocked) {
      expectedAttackerLoss = Math.min(attacker.hp, 6 + targetTile.city.level * 2);
    }
    summaryNotes.push(`Sieging ${targetTile.city.name}`);
  }

  return {
    attackerId: attacker.id,
    defenderId: defender?.id || null,
    targetCityName: targetTile?.city?.name,
    expectedAttackerLoss,
    expectedDefenderLoss,
    expectedCityDamage,
    isCounterFireBlocked,
    summaryNotes,
  };
}

export function executeCombat(
  state: GameState,
  attacker: Unit,
  targetCoord: HexCoord
): CombatResult {
  const preview = calculateCombatPreview(state, attacker, targetCoord);
  const atkTpl = UNIT_TEMPLATES[attacker.type];
  const defender = getUnitAt(state, targetCoord.q, targetCoord.r) || null;
  const targetTile = getTile(state, targetCoord.q, targetCoord.r);
  const gen = attacker.generalId ? state.generals[attacker.generalId] : null;

  const variance = 0.9 + Math.random() * 0.2;
  const defenderLoss = defender ? Math.min(defender.hp, Math.round(preview.expectedDefenderLoss * variance)) : 0;
  const cityDamage =
    targetTile?.city && targetTile.city.hp > 0
      ? Math.min(targetTile.city.hp, Math.round(preview.expectedCityDamage * variance))
      : 0;

  let counterBlocked = preview.isCounterFireBlocked;
  if (!counterBlocked && gen && gen.skill === 'blitzkrieg' && Math.random() < 0.5) {
    counterBlocked = true;
  }
  const attackerLoss = counterBlocked
    ? 0
    : Math.min(attacker.hp, Math.round(preview.expectedAttackerLoss * variance));

  attacker.hasAttacked = true;
  attacker.hp = Math.max(0, attacker.hp - attackerLoss);

  if (defender) {
    defender.hp = Math.max(0, defender.hp - defenderLoss);
    defender.xp += 10;
  }

  if (targetTile?.city && cityDamage > 0) {
    targetTile.city.hp = Math.max(0, targetTile.city.hp - cityDamage);
  }

  // Rocket Artillery Splash Damage
  const splashHits: { q: number; r: number; dmg: number }[] = [];
  if (atkTpl.splashRadius > 0) {
    const neighbors = getNeighbors(targetCoord.q, targetCoord.r, state.width, state.height);
    for (const n of neighbors) {
      const adjEnemy = getUnitAt(state, n.q, n.r);
      if (adjEnemy && areEnemies(state, attacker.nation, adjEnemy.nation)) {
        const splashDmg = Math.max(6, Math.round(defenderLoss * 0.4));
        adjEnemy.hp = Math.max(0, adjEnemy.hp - splashDmg);
        splashHits.push({ q: n.q, r: n.r, dmg: splashDmg });
      }
    }
  }

  attacker.xp += 15;

  return {
    attackerLoss,
    defenderLoss,
    cityDamage,
    splashHits,
    defenderDestroyed: defender ? defender.hp <= 0 : false,
    attackerDestroyed: attacker.hp <= 0,
  };
}
