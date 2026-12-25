import { TERRAIN_DATA } from '../data/terrain';
import { UNIT_TEMPLATES } from '../data/units';
import type { GameState, HexCoord } from '../types/game';
import { getTile, hexDistance } from './hexMath';

export function updateFogOfWar(state: GameState): void {
  const playerFaction = state.nations[state.playerNation].faction;

  for (const tile of state.tiles) {
    tile.visibleToPlayer = false;
    const tileFaction = tile.nation ? state.nations[tile.nation].faction : null;
    if (tile.nation === state.playerNation || (tileFaction && tileFaction === playerFaction)) {
      tile.visibleToPlayer = true;
      tile.exploredByPlayer = true;
    }
    if (tile.reconRevealTurns > 0) {
      tile.visibleToPlayer = true;
      tile.exploredByPlayer = true;
    }
  }

  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const unitFaction = state.nations[unit.nation].faction;
    if (unit.nation !== state.playerNation && unitFaction !== playerFaction) continue;

    const tpl = UNIT_TEMPLATES[unit.type];
    const unitTile = getTile(state, unit.q, unit.r);
    let sight = tpl.sightRange;
    if (unitTile?.terrain === 'hills') sight += 1;
    if (state.weather === 'fog') sight = Math.max(2, sight - 1);

    for (const tile of state.tiles) {
      const d = hexDistance(unit, tile);
      if (d > sight) continue;
      const conceal = TERRAIN_DATA[tile.terrain].concealment;
      if (conceal > 0 && d > sight - conceal && tpl.type !== 'armored_car') continue;
      tile.visibleToPlayer = true;
      tile.exploredByPlayer = true;
    }
  }
}

export function isHexVisibleToPlayer(state: GameState, coord: HexCoord): boolean {
  if (!state.enableFogOfWar) return true;
  const tile = getTile(state, coord.q, coord.r);
  return tile ? tile.visibleToPlayer : false;
}
