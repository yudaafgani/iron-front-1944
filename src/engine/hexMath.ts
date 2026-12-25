import { TERRAIN_DATA } from '../data/terrain';
import { UNIT_TEMPLATES } from '../data/units';
import type { GameState, HexCoord, HexTile, NationId, Unit } from '../types/game';

export const HEX_SIZE = 34;

export function offsetToCube(q: number, r: number): { x: number; y: number; z: number } {
  const x = q - ((r - (r & 1)) >> 1);
  const z = r;
  const y = -x - z;
  return { x, y, z };
}

export function hexDistance(a: HexCoord, b: HexCoord): number {
  const ac = offsetToCube(a.q, a.r);
  const bc = offsetToCube(b.q, b.r);
  return Math.max(Math.abs(ac.x - bc.x), Math.abs(ac.y - bc.y), Math.abs(ac.z - bc.z));
}

export function getNeighbors(q: number, r: number, width: number, height: number): HexCoord[] {
  const evenDirs = [
    [+1, 0],
    [0, -1],
    [-1, -1],
    [-1, 0],
    [-1, +1],
    [0, +1],
  ];
  const oddDirs = [
    [+1, 0],
    [+1, -1],
    [0, -1],
    [-1, 0],
    [0, +1],
    [+1, +1],
  ];
  const dirs = (r & 1) === 0 ? evenDirs : oddDirs;
  const res: HexCoord[] = [];
  for (const [dq, dr] of dirs) {
    const nq = q + dq;
    const nr = r + dr;
    if (nq >= 0 && nq < width && nr >= 0 && nr < height) {
      res.push({ q: nq, r: nr });
    }
  }
  return res;
}

export function hexToPixel(q: number, r: number, size: number = HEX_SIZE): { x: number; y: number } {
  const w = Math.sqrt(3) * size;
  const h = 2 * size;
  const x = w * (q + 0.5 * (r & 1)) + size;
  const y = h * 0.75 * r + size;
  return { x, y };
}

export function pixelToHex(px: number, py: number, size: number = HEX_SIZE): HexCoord {
  const x = px - size;
  const y = py - size;
  const qf = ((Math.sqrt(3) / 3) * x - (1 / 3) * y) / size;
  const rf = ((2 / 3) * y) / size;
  const xf = qf;
  const zf = rf;
  const yf = -xf - zf;

  let rx = Math.round(xf);
  let ry = Math.round(yf);
  let rz = Math.round(zf);

  const xDiff = Math.abs(rx - xf);
  const yDiff = Math.abs(ry - yf);
  const zDiff = Math.abs(rz - zf);

  if (xDiff > yDiff && xDiff > zDiff) rx = -ry - rz;
  else if (yDiff > zDiff) ry = -rx - rz;
  else rz = -rx - ry;

  const col = rx + ((rz - (rz & 1)) >> 1);
  return { q: col, r: rz };
}

export function getTile(state: GameState, q: number, r: number): HexTile | undefined {
  if (q < 0 || q >= state.width || r < 0 || r >= state.height) return undefined;
  return state.tiles[r * state.width + q];
}

export function getUnitAt(state: GameState, q: number, r: number): Unit | undefined {
  return state.units.find((u) => u.q === q && u.r === r && u.hp > 0);
}

export function areEnemies(state: GameState, a: NationId, b: NationId): boolean {
  const fa = state.nations[a]?.faction;
  const fb = state.nations[b]?.faction;
  if (!fa || !fb || fa === 'neutral' || fb === 'neutral') return false;
  return fa !== fb;
}

export function isAdjacentToEnemy(state: GameState, q: number, r: number, nation: NationId): boolean {
  const neighbors = getNeighbors(q, r, state.width, state.height);
  return neighbors.some((n) => {
    const u = getUnitAt(state, n.q, n.r);
    return u && areEnemies(state, nation, u.nation);
  });
}

export function getMoveCost(state: GameState, unit: Unit, toTile: HexTile): number {
  const tpl = UNIT_TEMPLATES[unit.type];
  const cost = TERRAIN_DATA[toTile.terrain].moveCost[tpl.movementClass];
  if (cost >= 99) return 99;
  if (state.weather === 'rain' && (toTile.terrain === 'plains' || toTile.terrain === 'mud')) {
    return cost * 1.25;
  }
  return cost;
}

export function hexKey(q: number, r: number): string {
  return `${q},${r}`;
}

export function parseHexKey(key: string): HexCoord {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
}

export function computeReachableHexes(state: GameState, unit: Unit): Map<string, number> {
  const costs = new Map<string, number>();
  const startKey = hexKey(unit.q, unit.r);
  costs.set(startKey, 0);
  if (unit.moveLeft <= 0) return costs;

  // General March stars bonus
  const gen = unit.generalId ? state.generals[unit.generalId] : null;
  const effectiveMove = unit.moveLeft + (gen ? Math.floor(gen.marchStars / 3) : 0);

  const queue: { q: number; r: number; cost: number }[] = [{ q: unit.q, r: unit.r, cost: 0 }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const curr = queue.shift()!;
    const currKey = hexKey(curr.q, curr.r);
    if (curr.cost > (costs.get(currKey) ?? Infinity)) continue;

    const inZoc =
      (curr.q !== unit.q || curr.r !== unit.r) &&
      isAdjacentToEnemy(state, curr.q, curr.r, unit.nation);
    if (inZoc) continue;

    const neighbors = getNeighbors(curr.q, curr.r, state.width, state.height);
    for (const n of neighbors) {
      const tile = getTile(state, n.q, n.r);
      if (!tile) continue;

      const occupant = getUnitAt(state, n.q, n.r);
      if (occupant) continue;

      // Cannot move onto an enemy city that still has HP > 0
      if (tile.city && tile.city.hp > 0 && tile.nation && areEnemies(state, unit.nation, tile.nation)) {
        continue;
      }

      const stepCost = getMoveCost(state, unit, tile);
      if (stepCost >= 99) continue;

      const newCost = curr.cost + stepCost;
      if (newCost > effectiveMove + 0.01) continue;

      const nKey = hexKey(n.q, n.r);
      if (newCost < (costs.get(nKey) ?? Infinity)) {
        costs.set(nKey, newCost);
        queue.push({ q: n.q, r: n.r, cost: newCost });
      }
    }
  }

  return costs;
}

export function getAttackableHexes(state: GameState, unit: Unit): HexCoord[] {
  if (unit.hasAttacked) return [];
  const tpl = UNIT_TEMPLATES[unit.type];
  if (tpl.attackRange === 0) return [];

  const targets: HexCoord[] = [];
  const seen = new Set<string>();

  // 1. Enemy units in range
  for (const enemy of state.units) {
    if (enemy.hp <= 0 || !areEnemies(state, unit.nation, enemy.nation)) continue;
    const dist = hexDistance(unit, enemy);
    if (dist >= tpl.minRange && dist <= tpl.attackRange) {
      const k = hexKey(enemy.q, enemy.r);
      if (!seen.has(k)) {
        seen.add(k);
        targets.push({ q: enemy.q, r: enemy.r });
      }
    }
  }

  // 2. Enemy cities with HP > 0 in range (even if empty!)
  for (const tile of state.tiles) {
    if (!tile.city || tile.city.hp <= 0 || !tile.nation) continue;
    if (!areEnemies(state, unit.nation, tile.nation)) continue;
    const dist = hexDistance(unit, tile);
    if (dist >= tpl.minRange && dist <= tpl.attackRange) {
      const k = hexKey(tile.q, tile.r);
      if (!seen.has(k)) {
        seen.add(k);
        targets.push({ q: tile.q, r: tile.r });
      }
    }
  }

  return targets;
}
