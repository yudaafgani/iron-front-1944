export type Faction = 'allies' | 'axis';

export type TerrainType =
  | 'plains'
  | 'forest'
  | 'urban'
  | 'hills'
  | 'river'
  | 'bridge'
  | 'mud'
  | 'beach'
  | 'road'
  | 'sea';

export type WeatherType = 'clear' | 'rain' | 'fog' | 'frost';

export type MovementClass = 'foot' | 'wheeled' | 'tracked';

export type UnitType =
  | 'infantry'
  | 'engineer'
  | 'paratrooper'
  | 'recon'
  | 'medium_tank'
  | 'heavy_tank'
  | 'artillery'
  | 'anti_tank'
  | 'anti_air'
  | 'supply_truck';

export type DoctrineType =
  | 'artillery_barrage'
  | 'air_recon'
  | 'tactical_airstrike'
  | 'emergency_resupply'
  | 'forced_march';

export interface HexCoord {
  q: number;
  r: number;
}

export interface HexTile {
  q: number;
  r: number;
  terrain: TerrainType;
  owner: Faction | null;
  isVictoryPoint: boolean;
  isSupplyHub: boolean;
  isFactory: boolean;
  name?: string;
  elevation: number;
  /** Dynamic supply status for each faction */
  supplyAllies: 'supplied' | 'low' | 'cut_off';
  supplyAxis: 'supplied' | 'low' | 'cut_off';
  /** Fog of war per faction */
  visibleAllies: boolean;
  exploredAllies: boolean;
  visibleAxis: boolean;
  exploredAxis: boolean;
  /** Temporary recon reveal turns remaining */
  reconRevealTurns: number;
  /** Fortification / trench level 0-2 */
  fortification: number;
}

export interface UnitTemplate {
  type: UnitType;
  nameAllies: string;
  nameAxis: string;
  shortCode: string;
  movementClass: MovementClass;
  isArmored: boolean;
  maxHp: number;
  maxMorale: number;
  maxAmmo: number;
  maxFuel: number;
  movePoints: number;
  sightRange: number;
  attackRange: number;
  minRange: number;
  softAttack: number;
  hardAttack: number;
  armor: number;
  penetration: number;
  defense: number;
  costManpower: number;
  costMunitions: number;
  costFuel: number;
  canCapture: boolean;
  canBuildBridge: boolean;
  isSupplySource: boolean;
  description: string;
}

export interface Unit {
  id: string;
  type: UnitType;
  faction: Faction;
  name: string;
  q: number;
  r: number;
  hp: number;
  maxHp: number;
  morale: number;
  maxMorale: number;
  ammo: number;
  maxAmmo: number;
  fuel: number;
  maxFuel: number;
  moveLeft: number;
  maxMove: number;
  hasAttacked: boolean;
  entrenched: number; // 0, 1, 2
  xp: number; // 0..300 (veterancy levels 0-3)
  suppressed: boolean;
  supplyStatus: 'supplied' | 'low' | 'cut_off';
}

export interface FactionResources {
  manpower: number;
  fuel: number;
  munitions: number;
  commandPoints: number;
  manpowerIncome: number;
  fuelIncome: number;
  munitionsIncome: number;
}

export interface CombatModifiers {
  terrainDefense: number;
  entrenchBonus: number;
  combinedArmsBonus: number;
  flankingBonus: number;
  supplyPenalty: number;
  moraleModifier: number;
  armorRatio: number;
  weatherModifier: number;
  veterancyBonus: number;
  isCounterFireBlocked: boolean;
}

export interface CombatPreview {
  attackerId: string;
  defenderId: string;
  expectedAttackerLoss: number;
  expectedDefenderLoss: number;
  expectedDefenderMoraleLoss: number;
  canRetreat: boolean;
  modifiers: CombatModifiers;
  summaryNotes: string[];
}

export interface CombatLogEntry {
  turn: number;
  faction: Faction | 'system';
  message: string;
  type: 'combat' | 'capture' | 'supply' | 'doctrine' | 'system';
}

export interface ScenarioConfig {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  description: string;
  width: number;
  height: number;
  maxTurns: number;
  playerFaction: Faction;
  defaultWeather: WeatherType;
  vpTarget: number;
}

export interface GameState {
  scenarioId: string;
  scenarioTitle: string;
  turn: number;
  maxTurns: number;
  activeFaction: Faction;
  playerFaction: Faction;
  weather: WeatherType;
  width: number;
  height: number;
  tiles: HexTile[];
  units: Unit[];
  resources: Record<Faction, FactionResources>;
  vpTarget: number;
  selectedUnitId: string | null;
  selectedHex: HexCoord | null;
  activeDoctrine: DoctrineType | null;
  showSupplyOverlay: boolean;
  enableFogOfWar: boolean;
  winner: Faction | 'draw' | null;
  winReason: string | null;
  logs: CombatLogEntry[];
}
