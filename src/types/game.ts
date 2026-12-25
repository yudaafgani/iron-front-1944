export type Faction = 'allies' | 'axis' | 'neutral';

export type NationId =
  | 'germany'
  | 'ussr'
  | 'uk'
  | 'usa'
  | 'france'
  | 'italy'
  | 'poland'
  | 'spain';

export type TerrainType =
  | 'plains'
  | 'forest'
  | 'urban'
  | 'hills'
  | 'river'
  | 'bridge'
  | 'mud'
  | 'desert'
  | 'road'
  | 'sea'
  | 'port';

export type WeatherType = 'clear' | 'rain' | 'fog' | 'frost';

export type MovementClass = 'foot' | 'wheeled' | 'tracked' | 'naval';

export type UnitType =
  | 'infantry'
  | 'motorized_inf'
  | 'commando'
  | 'armored_car'
  | 'medium_tank'
  | 'heavy_tank'
  | 'field_artillery'
  | 'rocket_artillery'
  | 'destroyer'
  | 'cruiser'
  | 'battleship'
  | 'carrier';

export type AirStrikeType = 'fighter' | 'bomber' | 'strategic_bomber' | 'paratroop';

export type TechCategory = 'infantry' | 'armor' | 'artillery' | 'air' | 'naval' | 'economy';

export interface HexCoord {
  q: number;
  r: number;
}

export interface CityData {
  name: string;
  level: number; // 1..4
  hp: number;
  maxHp: number;
  isCapital: boolean;
  hasFactory: boolean;
  hasAirport: boolean;
  hasTechLab: boolean;
  hasMarket: boolean;
  aaLevel: number; // 0..2
}

export interface HexTile {
  q: number;
  r: number;
  terrain: TerrainType;
  nation: NationId | null;
  city?: CityData;
  isOilField?: boolean;
  elevation: number;
  visibleToPlayer: boolean;
  exploredByPlayer: boolean;
  reconRevealTurns: number;
}

export type GeneralSkill =
  | 'panzer_leader'
  | 'blitzkrieg'
  | 'artillery_barrage'
  | 'infantry_leader'
  | 'tide_of_iron'
  | 'air_commander'
  | 'fleet_commander';

export interface General {
  id: string;
  name: string;
  nation: NationId;
  rank: string;
  infantryStars: number; // 0..5
  armorStars: number;
  artilleryStars: number;
  airStars: number;
  navalStars: number;
  marchStars: number;
  skill: GeneralSkill;
  skillDesc: string;
  costMoney: number;
  assignedUnitId: string | null;
  color: string;
}

export interface UnitTemplate {
  type: UnitType;
  name: string;
  shortCode: string;
  category: 'infantry' | 'armor' | 'artillery' | 'naval';
  movementClass: MovementClass;
  isArmored: boolean;
  isNaval: boolean;
  maxHp: number;
  maxMorale: number;
  movePoints: number;
  sightRange: number;
  attackRange: number;
  minRange: number;
  softAttack: number;
  hardAttack: number;
  armor: number;
  penetration: number;
  splashRadius: number; // >0 for rocket artillery
  costMoney: number;
  costIndustry: number;
  costTech: number;
  canCapture: boolean;
  description: string;
}

export interface Unit {
  id: string;
  type: UnitType;
  nation: NationId;
  name: string;
  q: number;
  r: number;
  hp: number;
  maxHp: number;
  morale: number;
  maxMorale: number;
  moveLeft: number;
  maxMove: number;
  hasAttacked: boolean;
  entrenched: number;
  xp: number;
  stackSize: number; // 1..3 visual/strength tier
  generalId: string | null;
  isEmbarked: boolean;
}

export interface NationState {
  id: NationId;
  name: string;
  shortName: string;
  faction: Faction;
  color: string;
  borderColor: string;
  flagEmoji: string;
  money: number;
  industry: number;
  tech: number;
  moneyIncome: number;
  industryIncome: number;
  techIncome: number;
  techLevels: Record<TechCategory, number>; // 0..5
  defeated: boolean;
}

export interface CombatPreview {
  attackerId: string;
  defenderId: string | null;
  targetCityName?: string;
  expectedAttackerLoss: number;
  expectedDefenderLoss: number;
  expectedCityDamage: number;
  isCounterFireBlocked: boolean;
  summaryNotes: string[];
}

export interface CombatLogEntry {
  turn: number;
  nation: NationId | 'system';
  message: string;
  type: 'combat' | 'capture' | 'air' | 'tech' | 'diplomacy' | 'system';
}

export interface ScenarioConfig {
  id: string;
  title: string;
  year: number;
  subtitle: string;
  description: string;
  width: number;
  height: number;
  maxTurns: number;
  playableNations: NationId[];
}

export interface GameState {
  scenarioId: string;
  scenarioTitle: string;
  year: number;
  turn: number;
  maxTurns: number;
  playerNation: NationId;
  activeNation: NationId;
  turnOrder: NationId[];
  weather: WeatherType;
  width: number;
  height: number;
  tiles: HexTile[];
  units: Unit[];
  nations: Record<NationId, NationState>;
  generals: Record<string, General>;
  selectedUnitId: string | null;
  selectedHex: HexCoord | null;
  activeAirMission: {
    sourceCityQ: number;
    sourceCityR: number;
    type: AirStrikeType;
    range: number;
  } | null;
  enableFogOfWar: boolean;
  winner: Faction | null;
  winReason: string | null;
  logs: CombatLogEntry[];
}
