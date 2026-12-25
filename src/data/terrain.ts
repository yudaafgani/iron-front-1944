import type { MovementClass, TerrainType } from '../types/game';

export interface TerrainInfo {
  type: TerrainType;
  label: string;
  defenseBonus: number;
  concealment: number;
  moveCost: Record<MovementClass, number>;
  color: string;
  accentColor: string;
}

export const TERRAIN_DATA: Record<TerrainType, TerrainInfo> = {
  plains: {
    type: 'plains',
    label: 'Plains',
    defenseBonus: 0,
    concealment: 0,
    moveCost: { foot: 1, wheeled: 1, tracked: 1, naval: 99 },
    color: '#7c8b5a',
    accentColor: '#697849',
  },
  road: {
    type: 'road',
    label: 'Highway',
    defenseBonus: -5,
    concealment: 0,
    moveCost: { foot: 0.8, wheeled: 0.6, tracked: 0.7, naval: 99 },
    color: '#8c8369',
    accentColor: '#5c5543',
  },
  forest: {
    type: 'forest',
    label: 'Forest',
    defenseBonus: 25,
    concealment: 1,
    moveCost: { foot: 1.5, wheeled: 2.5, tracked: 2, naval: 99 },
    color: '#46663c',
    accentColor: '#2d4526',
  },
  hills: {
    type: 'hills',
    label: 'Mountains / Hills',
    defenseBonus: 30,
    concealment: 0,
    moveCost: { foot: 1.8, wheeled: 3, tracked: 2.2, naval: 99 },
    color: '#8d795a',
    accentColor: '#6a593f',
  },
  urban: {
    type: 'urban',
    label: 'City / Fortress',
    defenseBonus: 40,
    concealment: 1,
    moveCost: { foot: 1, wheeled: 1, tracked: 1.2, naval: 99 },
    color: '#6b6761',
    accentColor: '#44413c',
  },
  river: {
    type: 'river',
    label: 'River',
    defenseBonus: -15,
    concealment: 0,
    moveCost: { foot: 2, wheeled: 2.5, tracked: 2.5, naval: 99 },
    color: '#3c6e8c',
    accentColor: '#2b526a',
  },
  bridge: {
    type: 'bridge',
    label: 'Bridge',
    defenseBonus: 0,
    concealment: 0,
    moveCost: { foot: 1, wheeled: 1, tracked: 1, naval: 99 },
    color: '#3c6e8c',
    accentColor: '#9e825a',
  },
  mud: {
    type: 'mud',
    label: 'Marsh',
    defenseBonus: 10,
    concealment: 0,
    moveCost: { foot: 2, wheeled: 3.5, tracked: 2.5, naval: 99 },
    color: '#5f5542',
    accentColor: '#473e2f',
  },
  desert: {
    type: 'desert',
    label: 'Desert',
    defenseBonus: -5,
    concealment: 0,
    moveCost: { foot: 1.5, wheeled: 1.5, tracked: 1.2, naval: 99 },
    color: '#c9b47a',
    accentColor: '#ab955c',
  },
  sea: {
    type: 'sea',
    label: 'Open Sea',
    defenseBonus: 0,
    concealment: 0,
    moveCost: { foot: 2, wheeled: 2, tracked: 2, naval: 1 },
    color: '#254863',
    accentColor: '#1b364b',
  },
  port: {
    type: 'port',
    label: 'Naval Port',
    defenseBonus: 20,
    concealment: 0,
    moveCost: { foot: 1, wheeled: 1, tracked: 1, naval: 1 },
    color: '#335c7a',
    accentColor: '#9e825a',
  },
};
