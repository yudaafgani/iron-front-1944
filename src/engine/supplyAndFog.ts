import { TERRAIN_DATA } from '../data/terrain';
import { UNIT_TEMPLATES } from '../data/units';
import type { Faction, GameState, HexCoord } from '../types/game';
import { getNeighbors, getTile, getUnitAt, hexDistance, hexKey, isAdjacentToEnemy } from './hexMath';

/**
 * Recomputes Fog of War for both factions.
 */
export function updateFogOfWar(state: GameState): void {
  for (const tile of state.tiles) {
    tile.visibleAllies = false;
    tile.visibleAxis = false;

    // Controlled cities/hubs grant 1-hex local vision
    if (tile.owner === 'allies') {
      tile.visibleAllies = true;
      tile.exploredAllies = true;
    } else if (tile.owner === 'axis') {
      tile.visibleAxis = true;
      tile.exploredAxis = true;
    }

    if (tile.reconRevealTurns > 0) {
      tile.visibleAllies = true;
      tile.exploredAllies = true;
      tile.visibleAxis = true;
      tile.exploredAxis = true;
    }
  }

  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const tpl = UNIT_TEMPLATES[unit.type];
    const unitTile = getTile(state, unit.q, unit.r);
    let sight = tpl.sightRange;
    if (unitTile && unitTile.terrain === 'hills') sight += 1;
    if (state.weather === 'fog') sight = Math.max(1, sight - 1);

    for (const tile of state.tiles) {
      const dist = hexDistance(unit, tile);
      if (dist > sight) continue;

      // Concealment in forests/urban: enemy must be within 1 hex (or unit is recon)
      const concealment = TERRAIN_DATA[tile.terrain].concealment;
      if (concealment > 0 && dist > sight - concealment && tpl.type !== 'recon') {
        continue;
      }

      if (unit.faction === 'allies') {
        tile.visibleAllies = true;
        tile.exploredAllies = true;
      } else {
        tile.visibleAxis = true;
        tile.exploredAxis = true;
      }
    }
  }
}

/**
 * Computes Supply Network for a single faction using BFS from Supply Hubs and Supply Trucks.
 */
function computeFactionSupply(state: GameState, faction: Faction): void {
  const distMap = new Map<string, number>();
  const queue: { q: number; r: number; dist: number }[] = [];

  // 1. Fixed Supply Hubs (Cities/Ports owned by faction)
  for (const tile of state.tiles) {
    if (tile.isSupplyHub && tile.owner === faction) {
      const k = hexKey(tile.q, tile.r);
      distMap.set(k, 0);
      queue.push({ q: tile.q, r: tile.r, dist: 0 });
    }
  }

  // 2. Mobile Supply Trucks (if they themselves aren't completely isolated, or they project a 2-hex buffer)
  for (const unit of state.units) {
    if (unit.faction === faction && unit.hp > 0 && UNIT_TEMPLATES[unit.type].isSupplySource) {
      const k = hexKey(unit.q, unit.r);
      if (!distMap.has(k)) {
        distMap.set(k, 2); // Supply truck acts as forward depot (effective range 4-2 = 2..4)
        queue.push({ q: unit.q, r: unit.r, dist: 2 });
      }
    }
  }

  const MAX_SUPPLY_DIST = 7;

  while (queue.length > 0) {
    queue.sort((a, b) => a.dist - b.dist);
    const curr = queue.shift()!;
    const currKey = hexKey(curr.q, curr.r);
    if (curr.dist > (distMap.get(currKey) ?? Infinity)) continue;

    const neighbors = getNeighbors(curr.q, curr.r, state.width, state.height);
    for (const n of neighbors) {
      const tile = getTile(state, n.q, n.r);
      if (!tile) continue;
      if (!TERRAIN_DATA[tile.terrain].supplyPassable) continue;

      // Enemy units block supply; enemy ZOC slows supply unless friendly unit is standing there
      const occupant = getUnitAt(state, n.q, n.r);
      if (occupant && occupant.faction !== faction) continue;

      let stepCost = tile.terrain === 'road' || tile.terrain === 'bridge' ? 0.5 : 1.0;
      if (tile.terrain === 'hills' || tile.terrain === 'forest' || tile.terrain === 'mud') {
        stepCost = 1.5;
      }
      if (!occupant && isAdjacentToEnemy(state, n.q, n.r, faction)) {
        stepCost += 1.5; // Enemy ZOC disrupts unguarded supply lines
      }

      const newDist = curr.dist + stepCost;
      if (newDist > MAX_SUPPLY_DIST) continue;

      const nKey = hexKey(n.q, n.r);
      if (newDist < (distMap.get(nKey) ?? Infinity)) {
        distMap.set(nKey, newDist);
        queue.push({ q: n.q, r: n.r, dist: newDist });
      }
    }
  }

  // Apply supply status to tiles
  for (const tile of state.tiles) {
    const d = distMap.get(hexKey(tile.q, tile.r));
    let status: 'supplied' | 'low' | 'cut_off' = 'cut_off';
    if (d !== undefined) {
      status = d <= 4.5 ? 'supplied' : 'low';
    }
    if (faction === 'allies') tile.supplyAllies = status;
    else tile.supplyAxis = status;
  }

  // Apply supply status to units
  for (const unit of state.units) {
    if (unit.faction !== faction || unit.hp <= 0) continue;
    const tile = getTile(state, unit.q, unit.r);
    if (!tile) continue;
    unit.supplyStatus = faction === 'allies' ? tile.supplyAllies : tile.supplyAxis;
  }
}

export function updateSupplyNetwork(state: GameState): void {
  computeFactionSupply(state, 'allies');
  computeFactionSupply(state, 'axis');
}

export function isHexVisibleToPlayer(state: GameState, coord: HexCoord): boolean {
  if (!state.enableFogOfWar) return true;
  const tile = getTile(state, coord.q, coord.r);
  if (!tile) return false;
  return state.playerFaction === 'allies' ? tile.visibleAllies : tile.visibleAxis;
}
