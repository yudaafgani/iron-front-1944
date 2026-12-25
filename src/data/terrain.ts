import type { MovementClass, TerrainType } from '../types/game';

export interface TerrainInfo {
  type: TerrainType;
  label: string;
  defenseBonus: number; // % reduction or flat bonus in combat
  concealment: number; // reduces enemy sight into hex
  moveCost: Record<MovementClass, number>; // 99 = impassable
  supplyPassable: boolean;
  color: string;
  accentColor: string;
}

export const TERRAIN_DATA: Record<TerrainType, TerrainInfo> = {
  plains: {
    type: 'plains',
    label: 'Plains',
    defenseBonus: 0,
    concealment: 0,
    moveCost: { foot: 1, wheeled: 1, tracked: 1 },
    supplyPassable: true,
    color: '#7a8a58',
    accentColor: '#697849',
  },
  road: {
    type: 'road',
    label: 'Highway / Road',
    defenseBonus: -5,
    concealment: 0,
    moveCost: { foot: 1, wheeled: 0.5, tracked: 0.7 },
    supplyPassable: true,
    color: '#8c8369',
    accentColor: '#5c5543',
  },
  forest: {
    type: 'forest',
    label: 'Forest / Bocage',
    defenseBonus: 35,
    concealment: 1,
    moveCost: { foot: 1.5, wheeled: 3, tracked: 2.2 },
    supplyPassable: true,
    color: '#3f5e36',
    accentColor: '#2c4425',
  },
  hills: {
    type: 'hills',
    label: 'Highlands / Ridge',
    defenseBonus: 30,
    concealment: 0,
    moveCost: { foot: 1.5, wheeled: 2.5, tracked: 2 },
    supplyPassable: true,
    color: '#8c7a5b',
    accentColor: '#6d5d43',
  },
  urban: {
    type: 'urban',
    label: 'City / Strongpoint',
    defenseBonus: 45,
    concealment: 1,
    moveCost: { foot: 1, wheeled: 1, tracked: 1.5 },
    supplyPassable: true,
    color: '#6e6a64',
    accentColor: '#46433e',
  },
  river: {
    type: 'river',
    label: 'River (Fordable by Foot)',
    defenseBonus: -15,
    concealment: 0,
    moveCost: { foot: 3, wheeled: 99, tracked: 99 },
    supplyPassable: false,
    color: '#3c6e8c',
    accentColor: '#2b526a',
  },
  bridge: {
    type: 'bridge',
    label: 'Pontoon / Stone Bridge',
    defenseBonus: 0,
    concealment: 0,
    moveCost: { foot: 1, wheeled: 1, tracked: 1 },
    supplyPassable: true,
    color: '#3c6e8c',
    accentColor: '#9e825a',
  },
  mud: {
    type: 'mud',
    label: 'Marsh / Mud',
    defenseBonus: 10,
    concealment: 0,
    moveCost: { foot: 2, wheeled: 4, tracked: 3 },
    supplyPassable: true,
    color: '#5f5542',
    accentColor: '#473e2f',
  },
  beach: {
    type: 'beach',
    label: 'Coastal Beach',
    defenseBonus: -10,
    concealment: 0,
    moveCost: { foot: 1.5, wheeled: 2, tracked: 1.5 },
    supplyPassable: true,
    color: '#c2b280',
    accentColor: '#a49464',
  },
  sea: {
    type: 'sea',
    label: 'Deep Water',
    defenseBonus: 0,
    concealment: 0,
    moveCost: { foot: 99, wheeled: 99, tracked: 99 },
    supplyPassable: false,
    color: '#25445c',
    accentColor: '#1b3346',
  },
};
