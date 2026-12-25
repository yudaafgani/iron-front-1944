import type { Faction, HexTile, ScenarioConfig, TerrainType, Unit, UnitType } from '../types/game';
import { UNIT_TEMPLATES } from './units';

export interface ScenarioDefinition {
  config: ScenarioConfig;
  build: () => {
    tiles: HexTile[];
    units: Unit[];
    initialResources: Record<Faction, { manpower: number; fuel: number; munitions: number; commandPoints: number }>;
  };
}

let unitSeq = 1;
export function createUnit(type: UnitType, faction: Faction, q: number, r: number, customName?: string): Unit {
  const tpl = UNIT_TEMPLATES[type];
  return {
    id: `u_${unitSeq++}_${type}_${faction}`,
    type,
    faction,
    name: customName || (faction === 'allies' ? tpl.nameAllies : tpl.nameAxis),
    q,
    r,
    hp: tpl.maxHp,
    maxHp: tpl.maxHp,
    morale: tpl.maxMorale,
    maxMorale: tpl.maxMorale,
    ammo: tpl.maxAmmo,
    maxAmmo: tpl.maxAmmo,
    fuel: tpl.maxFuel,
    maxFuel: tpl.maxFuel,
    moveLeft: tpl.movePoints,
    maxMove: tpl.movePoints,
    hasAttacked: false,
    entrenched: 0,
    xp: 0,
    suppressed: false,
    supplyStatus: 'supplied',
  };
}

function makeGrid(width: number, height: number, defaultTerrain: TerrainType = 'plains'): HexTile[] {
  const tiles: HexTile[] = [];
  for (let r = 0; r < height; r++) {
    for (let q = 0; q < width; q++) {
      tiles.push({
        q,
        r,
        terrain: defaultTerrain,
        owner: null,
        isVictoryPoint: false,
        isSupplyHub: false,
        isFactory: false,
        elevation: 0,
        supplyAllies: 'cut_off',
        supplyAxis: 'cut_off',
        visibleAllies: false,
        exploredAllies: false,
        visibleAxis: false,
        exploredAxis: false,
        reconRevealTurns: 0,
        fortification: 0,
      });
    }
  }
  return tiles;
}

function setTile(
  tiles: HexTile[],
  width: number,
  q: number,
  r: number,
  patch: Partial<HexTile>
) {
  if (q < 0 || q >= width || r < 0) return;
  const idx = r * width + q;
  if (idx >= 0 && idx < tiles.length) {
    Object.assign(tiles[idx], patch);
    if (patch.terrain === 'hills') tiles[idx].elevation = 1;
  }
}

function paintLine(
  tiles: HexTile[],
  width: number,
  coords: [number, number][],
  patch: Partial<HexTile>
) {
  for (const [q, r] of coords) {
    setTile(tiles, width, q, r, patch);
  }
}

export const SCENARIOS: ScenarioDefinition[] = [
  {
    config: {
      id: 'normandy_1944',
      title: 'Operation Overlord: Caen Breakout',
      subtitle: 'Normandy, France — June 1944',
      date: 'June 12, 1944',
      description:
        'Allied forces have secured the beaches and must push inland across the Orne River, break through German bocage defenses, and capture Caen and Falaise.',
      width: 24,
      height: 16,
      maxTurns: 20,
      playerFaction: 'allies',
      defaultWeather: 'clear',
      vpTarget: 5,
    },
    build: () => {
      unitSeq = 1;
      const W = 24;
      const H = 16;
      const tiles = makeGrid(W, H, 'plains');

      // Northern coastline (sea + beach)
      for (let q = 0; q < W; q++) {
        setTile(tiles, W, q, 0, { terrain: 'sea' });
        setTile(tiles, W, q, 1, { terrain: 'beach', owner: 'allies' });
      }
      // Port / Beachhead Supply Hubs
      setTile(tiles, W, 3, 1, { terrain: 'urban', owner: 'allies', isSupplyHub: true, isFactory: true, isVictoryPoint: true, name: 'Arromanches Mulberry' });
      setTile(tiles, W, 11, 1, { terrain: 'urban', owner: 'allies', isSupplyHub: true, isFactory: true, name: 'Sword Beach HQ' });
      setTile(tiles, W, 19, 1, { terrain: 'beach', owner: 'allies' });

      // Orne River running diagonally/across
      const riverCoords: [number, number][] = [
        [0, 7], [1, 7], [2, 7], [3, 6], [4, 6], [5, 6], [6, 6], [7, 7],
        [8, 7], [9, 7], [10, 8], [11, 8], [12, 8], [13, 7], [14, 7], [15, 7],
        [16, 6], [17, 6], [18, 5], [19, 5], [20, 5], [21, 4], [22, 4], [23, 4],
      ];
      paintLine(tiles, W, riverCoords, { terrain: 'river' });

      // Bridges over Orne
      setTile(tiles, W, 5, 6, { terrain: 'bridge', name: 'Pegasus Bridge West' });
      setTile(tiles, W, 12, 8, { terrain: 'bridge', name: 'Pegasus Bridge' });
      setTile(tiles, W, 18, 5, { terrain: 'bridge', name: 'Ranville Crossing' });

      // Roads
      paintLine(tiles, W, [
        [3, 2], [3, 3], [4, 4], [5, 5], [5, 7], [5, 8], [5, 9], [5, 10], [5, 11], [6, 12],
        [11, 2], [11, 3], [11, 4], [11, 5], [12, 6], [12, 7], [12, 9], [12, 10], [12, 11], [12, 12], [12, 13],
        [6, 10], [7, 10], [8, 10], [9, 10], [10, 10], [11, 10], [13, 10], [14, 10], [15, 10], [16, 10], [17, 10], [18, 10],
        [18, 6], [18, 7], [18, 8], [18, 9],
      ], { terrain: 'road' });

      // Bocage Forests
      paintLine(tiles, W, [
        [1, 4], [2, 4], [2, 5], [4, 3], [6, 4], [7, 4], [8, 5], [9, 5],
        [14, 4], [15, 4], [16, 4], [1, 9], [2, 9], [2, 10], [3, 11],
        [8, 11], [9, 11], [10, 12], [15, 9], [16, 8], [20, 8], [21, 8], [21, 9],
      ], { terrain: 'forest' });

      // Hills / Ridges
      paintLine(tiles, W, [
        [7, 12], [8, 12], [9, 13], [14, 12], [15, 12], [16, 12], [17, 13], [20, 11], [21, 12],
      ], { terrain: 'hills' });

      // Mud near riverbanks
      paintLine(tiles, W, [[6, 7], [9, 8], [14, 8], [19, 6]], { terrain: 'mud' });

      // Key Cities / Victory Points
      setTile(tiles, W, 5, 10, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, isFactory: true, fortification: 1, name: 'Bayeux' });
      setTile(tiles, W, 12, 10, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, isFactory: true, fortification: 2, name: 'Caen' });
      setTile(tiles, W, 18, 10, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, fortification: 1, name: 'Troarn' });
      setTile(tiles, W, 12, 14, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, isFactory: true, fortification: 1, name: 'Falaise' });
      setTile(tiles, W, 4, 14, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, name: 'Villers-Bocage' });
      setTile(tiles, W, 20, 14, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, name: 'Argentan' });

      // Allied Starting Forces
      const units: Unit[] = [
        createUnit('infantry', 'allies', 3, 2, '1st US Infantry'),
        createUnit('infantry', 'allies', 5, 3, '50th Northumbrian'),
        createUnit('engineer', 'allies', 4, 4, '6th Airborne Eng.'),
        createUnit('medium_tank', 'allies', 3, 3, '741st Tank Bn (Sherman)'),
        createUnit('medium_tank', 'allies', 10, 3, '13th/18th Hussars'),
        createUnit('recon', 'allies', 7, 3, '2nd Household Cav.'),
        createUnit('artillery', 'allies', 4, 2, '7th Field Artillery'),
        createUnit('infantry', 'allies', 11, 3, '3rd British Div.'),
        createUnit('paratrooper', 'allies', 13, 4, '6th Airborne Paras'),
        createUnit('anti_tank', 'allies', 11, 4, '20th Anti-Tank Regt'),
        createUnit('supply_truck', 'allies', 6, 2, 'Red Ball Express'),
        createUnit('anti_air', 'allies', 9, 2, '40mm Bofors AA'),

        // Axis Defenders
        createUnit('infantry', 'axis', 5, 7, '352. Volksgrenadier'),
        createUnit('anti_tank', 'axis', 6, 8, 'Pak 40 Ambush'),
        createUnit('infantry', 'axis', 12, 9, '21. Panzer Grenadiers'),
        createUnit('medium_tank', 'axis', 11, 10, '21. Panzer Regt'),
        createUnit('heavy_tank', 'axis', 13, 11, 's.SS-Pz.Abt 101 (Tiger)'),
        createUnit('artillery', 'axis', 12, 12, '155. Artillerie Regt'),
        createUnit('infantry', 'axis', 18, 7, '711. Infanterie'),
        createUnit('recon', 'axis', 16, 8, 'Aufklärungs-Abt 21'),
        createUnit('anti_air', 'axis', 13, 10, '8.8cm Flak 36'),
        createUnit('infantry', 'axis', 5, 11, 'Lehr Panzergrenadier'),
        createUnit('medium_tank', 'axis', 4, 13, 'Panzer-Lehr Regt'),
        createUnit('supply_truck', 'axis', 12, 13, 'Nachschub Kolonne'),
      ];

      // Give entrenched bonus to initial Axis defenders in cities
      for (const u of units) {
        if (u.faction === 'axis' && (u.type === 'infantry' || u.type === 'anti_tank')) {
          u.entrenched = 1;
        }
      }

      return {
        tiles,
        units,
        initialResources: {
          allies: { manpower: 320, fuel: 260, munitions: 280, commandPoints: 8 },
          axis: { manpower: 260, fuel: 200, munitions: 240, commandPoints: 7 },
        },
      };
    },
  },

  {
    config: {
      id: 'kursk_1943',
      title: 'Operation Citadel: Kursk Salient',
      subtitle: 'Eastern Front — July 1943',
      date: 'July 12, 1943',
      description:
        'The largest tank battle in history. Axis armored spearheads clash against deeply entrenched Allied defenses across the Russian steppe.',
      width: 24,
      height: 16,
      maxTurns: 22,
      playerFaction: 'allies',
      defaultWeather: 'clear',
      vpTarget: 5,
    },
    build: () => {
      unitSeq = 1;
      const W = 24;
      const H = 16;
      const tiles = makeGrid(W, H, 'plains');

      // Roads
      paintLine(tiles, W, [
        [2, 8], [3, 8], [4, 8], [5, 8], [6, 8], [7, 8], [8, 8], [9, 8], [10, 8],
        [11, 8], [12, 8], [13, 8], [14, 8], [15, 8], [16, 8], [17, 8], [18, 8], [19, 8], [20, 8], [21, 8],
        [11, 2], [11, 3], [11, 4], [11, 5], [11, 6], [11, 7], [11, 9], [11, 10], [11, 11], [11, 12], [11, 13],
      ], { terrain: 'road' });

      // Psel River
      paintLine(tiles, W, [
        [8, 0], [8, 1], [9, 2], [9, 3], [9, 4], [10, 5], [10, 6], [10, 7], [10, 9], [10, 10], [11, 11], [11, 12], [12, 13], [12, 14], [12, 15],
      ], { terrain: 'river' });
      setTile(tiles, W, 10, 8, { terrain: 'bridge', name: 'Prokhorovka Bridge' });
      setTile(tiles, W, 9, 3, { terrain: 'bridge', name: 'Oboyan Crossing' });

      // Hills & Forests
      paintLine(tiles, W, [
        [6, 4], [7, 4], [7, 5], [14, 4], [15, 5], [15, 6], [16, 11], [17, 11], [17, 12],
      ], { terrain: 'hills' });
      paintLine(tiles, W, [
        [4, 2], [5, 2], [5, 3], [13, 12], [14, 13], [18, 3], [19, 4], [4, 12], [5, 13],
      ], { terrain: 'forest' });

      // Victory Points & Hubs
      setTile(tiles, W, 2, 8, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, isFactory: true, name: 'Belgorod HQ' });
      setTile(tiles, W, 5, 4, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, name: 'Tomarovka' });
      setTile(tiles, W, 11, 8, { terrain: 'urban', owner: 'allies', isVictoryPoint: true, isSupplyHub: true, fortification: 2, name: 'Prokhorovka' });
      setTile(tiles, W, 12, 3, { terrain: 'urban', owner: 'allies', isVictoryPoint: true, isSupplyHub: true, fortification: 1, name: 'Oboyan' });
      setTile(tiles, W, 18, 8, { terrain: 'urban', owner: 'allies', isVictoryPoint: true, isSupplyHub: true, isFactory: true, fortification: 1, name: 'Kursk Central' });
      setTile(tiles, W, 17, 13, { terrain: 'urban', owner: 'allies', isVictoryPoint: true, isSupplyHub: true, name: 'Stary Oskol' });

      const units: Unit[] = [
        // Allied (Soviet) Defenders
        createUnit('infantry', 'allies', 11, 7, '95th Guards Rifle'),
        createUnit('infantry', 'allies', 11, 9, '52nd Guards Rifle'),
        createUnit('anti_tank', 'allies', 12, 8, '57mm AT Battery'),
        createUnit('medium_tank', 'allies', 13, 7, '181st Tank Brigade'),
        createUnit('medium_tank', 'allies', 13, 9, '29th Tank Corps'),
        createUnit('heavy_tank', 'allies', 14, 8, '5th Guards Heavy Tank'),
        createUnit('artillery', 'allies', 15, 8, 'Katyusha Battery'),
        createUnit('engineer', 'allies', 11, 5, '42nd Sapper Bn'),
        createUnit('recon', 'allies', 11, 4, '3rd Guards Recon'),
        createUnit('supply_truck', 'allies', 16, 8, 'Front Supply Column'),

        // Axis Spearhead
        createUnit('heavy_tank', 'axis', 7, 8, 'LSSAH Tiger Company'),
        createUnit('heavy_tank', 'axis', 7, 7, 'Das Reich Tiger'),
        createUnit('medium_tank', 'axis', 6, 9, '3. Panzer Regt'),
        createUnit('medium_tank', 'axis', 6, 6, 'Totenkopf Panzer'),
        createUnit('infantry', 'axis', 5, 8, '1. SS-Panzergrenadier'),
        createUnit('infantry', 'axis', 7, 4, 'Großdeutschland'),
        createUnit('artillery', 'axis', 4, 8, 'Hummel Self-Propelled'),
        createUnit('anti_air', 'axis', 5, 7, '8.8cm Flak 36'),
        createUnit('engineer', 'axis', 8, 9, 'Panzer-Pioniere'),
        createUnit('recon', 'axis', 8, 4, 'Aufklärungs-Abt 1'),
        createUnit('supply_truck', 'axis', 3, 8, 'Versorgung Kolonne'),
      ];

      for (const u of units) {
        if (u.faction === 'allies' && (u.type === 'infantry' || u.type === 'anti_tank')) {
          u.entrenched = 2;
        }
      }

      return {
        tiles,
        units,
        initialResources: {
          allies: { manpower: 340, fuel: 240, munitions: 300, commandPoints: 8 },
          axis: { manpower: 280, fuel: 280, munitions: 280, commandPoints: 8 },
        },
      };
    },
  },

  {
    config: {
      id: 'el_alamein_1942',
      title: 'Second Battle of El Alamein',
      subtitle: 'North Africa — October 1942',
      date: 'October 24, 1942',
      description:
        'Desert warfare across open plains and rocky ridges. Fuel and supply lines are everything—cut off Axis armor to win the desert.',
      width: 24,
      height: 16,
      maxTurns: 20,
      playerFaction: 'allies',
      defaultWeather: 'clear',
      vpTarget: 4,
    },
    build: () => {
      unitSeq = 1;
      const W = 24;
      const H = 16;
      const tiles = makeGrid(W, H, 'beach');

      // Mediterranean Sea in North
      for (let q = 0; q < W; q++) {
        setTile(tiles, W, q, 0, { terrain: 'sea' });
        setTile(tiles, W, q, 1, { terrain: 'sea' });
      }
      // Coastal Highway
      for (let q = 0; q < W; q++) {
        setTile(tiles, W, q, 3, { terrain: 'road' });
      }
      // Desert Ridges (Hills)
      paintLine(tiles, W, [
        [6, 6], [7, 6], [8, 6], [9, 6], [10, 7],
        [13, 8], [14, 8], [15, 8], [16, 8],
        [7, 11], [8, 11], [9, 12], [10, 12],
      ], { terrain: 'hills' });

      // Qattara Depression (Mud/Impassable-ish marsh in South)
      paintLine(tiles, W, [
        [3, 14], [4, 14], [5, 14], [6, 14], [7, 14], [8, 14], [9, 14], [10, 14], [11, 14],
        [12, 14], [13, 14], [14, 14], [15, 14], [16, 14], [17, 14], [18, 14],
      ], { terrain: 'mud' });

      // Strongpoints
      setTile(tiles, W, 2, 3, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, isFactory: true, name: 'Sidi Abd el Rahman' });
      setTile(tiles, W, 9, 3, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, fortification: 2, name: 'Tel el Eisa' });
      setTile(tiles, W, 11, 8, { terrain: 'urban', owner: 'axis', isVictoryPoint: true, isSupplyHub: true, fortification: 1, name: 'Miteiriya Ridge' });
      setTile(tiles, W, 17, 3, { terrain: 'urban', owner: 'allies', isVictoryPoint: true, isSupplyHub: true, isFactory: true, name: 'El Alamein Station' });
      setTile(tiles, W, 20, 7, { terrain: 'urban', owner: 'allies', isVictoryPoint: true, isSupplyHub: true, isFactory: true, name: 'Alam Halfa' });

      const units: Unit[] = [
        createUnit('medium_tank', 'allies', 16, 4, '9th Armoured Brigade'),
        createUnit('medium_tank', 'allies', 15, 6, '1st Armoured Div.'),
        createUnit('infantry', 'allies', 15, 3, '9th Australian Div.'),
        createUnit('infantry', 'allies', 15, 8, '51st Highland Div.'),
        createUnit('recon', 'allies', 14, 10, 'Long Range Desert Grp'),
        createUnit('artillery', 'allies', 18, 5, 'Royal Horse Artillery'),
        createUnit('anti_tank', 'allies', 16, 8, '6-Pounder AT'),
        createUnit('supply_truck', 'allies', 19, 3, 'Desert Supply Convoy'),

        createUnit('medium_tank', 'axis', 8, 5, '15. Panzer Division'),
        createUnit('medium_tank', 'axis', 9, 9, '21. Panzer Division'),
        createUnit('infantry', 'axis', 9, 4, '164. Leichte Afrika'),
        createUnit('infantry', 'axis', 11, 7, 'Folgore Paratroopers'),
        createUnit('anti_tank', 'axis', 10, 6, '8.8cm Pak'),
        createUnit('artillery', 'axis', 7, 4, 'Afrika Artillerie'),
        createUnit('recon', 'axis', 10, 11, 'Aufklärungs-Abt 3'),
        createUnit('supply_truck', 'axis', 4, 3, 'Afrika Nachschub'),
      ];

      return {
        tiles,
        units,
        initialResources: {
          allies: { manpower: 300, fuel: 250, munitions: 280, commandPoints: 8 },
          axis: { manpower: 240, fuel: 160, munitions: 230, commandPoints: 7 },
        },
      };
    },
  },
];
