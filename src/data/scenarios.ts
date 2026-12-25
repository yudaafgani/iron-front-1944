import type {
  CityData,
  HexTile,
  NationId,
  NationState,
  ScenarioConfig,
  TerrainType,
  Unit,
  UnitType,
} from '../types/game';
import { NATIONS_META } from './nations';
import { UNIT_TEMPLATES } from './units';

export interface ScenarioDefinition {
  config: ScenarioConfig;
  build: (playerNation: NationId) => {
    tiles: HexTile[];
    units: Unit[];
    nations: Record<NationId, NationState>;
    turnOrder: NationId[];
  };
}

let unitSeq = 1;
export function createWC3Unit(
  type: UnitType,
  nation: NationId,
  q: number,
  r: number,
  stackSize: number = 1,
  generalId: string | null = null
): Unit {
  const tpl = UNIT_TEMPLATES[type];
  const hpMult = 1 + (stackSize - 1) * 0.25;
  const maxHp = Math.round(tpl.maxHp * hpMult);
  return {
    id: `u_${unitSeq++}_${type}_${nation}`,
    type,
    nation,
    name: `${NATIONS_META[nation].shortName} ${tpl.name}`,
    q,
    r,
    hp: maxHp,
    maxHp,
    morale: tpl.maxMorale,
    maxMorale: tpl.maxMorale,
    moveLeft: tpl.movePoints,
    maxMove: tpl.movePoints,
    hasAttacked: false,
    entrenched: 0,
    xp: 0,
    stackSize,
    generalId,
    isEmbarked: false,
  };
}

function makeEuropeMap(width: number, height: number): HexTile[] {
  const tiles: HexTile[] = [];
  for (let r = 0; r < height; r++) {
    for (let q = 0; q < width; q++) {
      tiles.push({
        q,
        r,
        terrain: 'plains',
        nation: null,
        elevation: 0,
        visibleToPlayer: false,
        exploredByPlayer: false,
        reconRevealTurns: 0,
      });
    }
  }

  const set = (q: number, r: number, terrain: TerrainType, nation: NationId | null = null, city?: Partial<CityData>) => {
    if (q < 0 || q >= width || r < 0 || r >= height) return;
    const t = tiles[r * width + q];
    t.terrain = terrain;
    if (nation) t.nation = nation;
    if (terrain === 'hills') t.elevation = 1;
    if (city) {
      const lvl = city.level || 2;
      const maxHp = lvl * 90 + (city.isCapital ? 80 : 0);
      t.city = {
        name: city.name || 'City',
        level: lvl,
        hp: maxHp,
        maxHp,
        isCapital: !!city.isCapital,
        hasFactory: !!city.hasFactory,
        hasAirport: !!city.hasAirport,
        hasTechLab: !!city.hasTechLab,
        hasMarket: !!city.hasMarket,
        aaLevel: city.aaLevel || 0,
      };
    }
  };

  // Paint Sea: Atlantic (west cols 0..3), North Sea (top rows 0..3), Mediterranean (rows 13..16)
  for (let r = 0; r < height; r++) {
    for (let q = 0; q < width; q++) {
      if (q <= 2) set(q, r, 'sea');
      if (r <= 1 && q <= 18) set(q, r, 'sea');
      // English Channel
      if (r === 5 && q >= 3 && q <= 8) set(q, r, 'sea');
      if (r === 4 && q >= 3 && q <= 7) set(q, r, 'sea');
      // Mediterranean Sea
      if (r >= 13 && r <= 15 && q >= 5 && q <= 23) set(q, r, 'sea');
      if (r === 16 && q >= 12 && q <= 24) set(q, r, 'sea');
    }
  }

  // Great Britain (cols 3..6, rows 2..4)
  const ukHexes: [number, number][] = [
    [4, 2], [5, 2], [4, 3], [5, 3], [6, 3], [3, 4], [4, 4],
  ];
  ukHexes.forEach(([q, r]) => set(q, r, 'plains', 'uk'));
  set(5, 3, 'urban', 'uk', { name: 'London', level: 4, isCapital: true, hasFactory: true, hasAirport: true, hasTechLab: true, hasMarket: true, aaLevel: 1 });
  set(4, 2, 'urban', 'uk', { name: 'Birmingham', level: 2, hasFactory: true });
  set(3, 4, 'port', 'uk', { name: 'Plymouth', level: 2, hasFactory: true });

  // Spain (cols 3..6, rows 9..13)
  for (let r = 9; r <= 13; r++) {
    for (let q = 3; q <= 6; q++) {
      set(q, r, r === 10 || r === 11 ? 'hills' : 'plains', 'spain');
    }
  }
  set(4, 11, 'urban', 'spain', { name: 'Madrid', level: 3, isCapital: true, hasFactory: true, hasMarket: true });

  // France (cols 6..10, rows 6..11)
  for (let r = 6; r <= 11; r++) {
    for (let q = 6; q <= 10; q++) {
      set(q, r, r === 9 && q >= 9 ? 'hills' : 'plains', 'france');
    }
  }
  set(7, 7, 'urban', 'france', { name: 'Paris', level: 4, isCapital: true, hasFactory: true, hasAirport: true, hasMarket: true, aaLevel: 1 });
  set(6, 9, 'urban', 'france', { name: 'Bordeaux', level: 2, hasFactory: true });
  set(8, 10, 'urban', 'france', { name: 'Lyon', level: 2, hasFactory: true, hasTechLab: true });
  set(8, 12, 'port', 'france', { name: 'Marseille', level: 2, hasAirport: true });

  // Germany (cols 11..15, rows 4..9)
  for (let r = 4; r <= 9; r++) {
    for (let q = 11; q <= 15; q++) {
      set(q, r, r === 8 ? 'forest' : 'plains', 'germany');
    }
  }
  set(13, 5, 'urban', 'germany', { name: 'Berlin', level: 4, isCapital: true, hasFactory: true, hasAirport: true, hasTechLab: true, hasMarket: true, aaLevel: 1 });
  set(11, 4, 'port', 'germany', { name: 'Hamburg', level: 3, hasFactory: true, hasAirport: true });
  set(11, 7, 'urban', 'germany', { name: 'Cologne', level: 3, hasFactory: true });
  set(13, 9, 'urban', 'germany', { name: 'Munich', level: 3, hasFactory: true, hasTechLab: true });

  // Italy (cols 11..14, rows 10..14)
  const itaHexes: [number, number][] = [
    [11, 10], [12, 10], [13, 10], [11, 11], [12, 11], [12, 12], [13, 12], [13, 13], [14, 13],
  ];
  itaHexes.forEach(([q, r]) => set(q, r, r === 10 ? 'hills' : 'plains', 'italy'));
  set(12, 10, 'urban', 'italy', { name: 'Milan', level: 3, hasFactory: true });
  set(12, 12, 'urban', 'italy', { name: 'Rome', level: 4, isCapital: true, hasFactory: true, hasAirport: true, hasMarket: true });
  set(13, 13, 'port', 'italy', { name: 'Naples', level: 2, hasAirport: true });

  // Poland (cols 16..19, rows 5..8)
  for (let r = 5; r <= 8; r++) {
    for (let q = 16; q <= 19; q++) {
      set(q, r, q === 17 && r === 7 ? 'forest' : 'plains', 'poland');
    }
  }
  set(17, 6, 'urban', 'poland', { name: 'Warsaw', level: 3, isCapital: true, hasFactory: true, hasAirport: true });
  set(17, 8, 'urban', 'poland', { name: 'Krakow', level: 2, hasFactory: true });

  // USSR (cols 20..29, rows 2..12)
  for (let r = 2; r <= 12; r++) {
    for (let q = 20; q <= 29; q++) {
      let terr: TerrainType = 'plains';
      if ((q + r) % 7 === 0) terr = 'forest';
      if (q === 21 && r >= 6 && r <= 8) terr = 'mud';
      set(q, r, terr, 'ussr');
    }
  }
  set(22, 3, 'port', 'ussr', { name: 'Leningrad', level: 3, hasFactory: true, hasAirport: true });
  set(21, 6, 'urban', 'ussr', { name: 'Minsk', level: 2, hasFactory: true });
  set(22, 9, 'urban', 'ussr', { name: 'Kiev', level: 3, hasFactory: true, hasAirport: true });
  set(26, 5, 'urban', 'ussr', { name: 'Moscow', level: 4, isCapital: true, hasFactory: true, hasAirport: true, hasTechLab: true, hasMarket: true, aaLevel: 2 });
  set(27, 10, 'urban', 'ussr', { name: 'Stalingrad', level: 3, hasFactory: true, hasAirport: true });
  tiles[11 * width + 28].isOilField = true; // Caucasus Oil

  // North Africa (rows 16..19)
  for (let r = 16; r <= 19; r++) {
    for (let q = 4; q <= 29; q++) {
      if (q <= 10) set(q, r, 'desert', 'france');
      else if (q <= 18) set(q, r, 'desert', 'italy');
      else set(q, r, 'desert', 'uk');
    }
  }
  set(6, 17, 'port', 'france', { name: 'Algiers', level: 2, hasAirport: true });
  set(13, 17, 'port', 'italy', { name: 'Tripoli', level: 2, hasFactory: true, hasAirport: true });
  set(17, 17, 'urban', 'italy', { name: 'Tobruk', level: 2 });
  set(22, 17, 'port', 'uk', { name: 'Alexandria', level: 3, hasFactory: true, hasAirport: true });
  set(24, 18, 'urban', 'uk', { name: 'Cairo', level: 3, hasFactory: true, hasMarket: true });

  // Rivers
  [[10, 6], [10, 7], [10, 8], [15, 5], [15, 6], [24, 8], [24, 9], [25, 10]].forEach(([q, r]) => {
    if (tiles[r * width + q].terrain === 'plains') {
      tiles[r * width + q].terrain = 'river';
    }
  });
  set(10, 7, 'bridge');
  set(15, 6, 'bridge');

  return tiles;
}

function buildInitialNations(): Record<NationId, NationState> {
  const res = {} as Record<NationId, NationState>;
  (Object.keys(NATIONS_META) as NationId[]).forEach((id) => {
    const m = NATIONS_META[id];
    res[id] = {
      id,
      name: m.name,
      shortName: m.shortName,
      faction: m.defaultFaction,
      color: m.color,
      borderColor: m.borderColor,
      flagEmoji: m.flagEmoji,
      money: id === 'germany' || id === 'ussr' || id === 'uk' ? 350 : 250,
      industry: id === 'germany' || id === 'ussr' ? 160 : 110,
      tech: 45,
      moneyIncome: 0,
      industryIncome: 0,
      techIncome: 0,
      techLevels: {
        infantry: 1,
        armor: 1,
        artillery: 1,
        air: 1,
        naval: 1,
        economy: 1,
      },
      defeated: false,
    };
  });
  return res;
}

export const CONQUEST_SCENARIOS: ScenarioDefinition[] = [
  {
    config: {
      id: 'conquest_1939',
      title: '1939: Storm Over Europe',
      year: 1939,
      subtitle: 'Europe & North Africa Conquest',
      description:
        'September 1939. Command any major power in the European and Mediterranean theater. Build cities, assign Generals, launch Air Strikes, and conquer Europe!',
      width: 30,
      height: 20,
      maxTurns: 45,
      playableNations: ['germany', 'ussr', 'uk', 'france', 'italy', 'poland'],
    },
    build: () => {
      unitSeq = 1;
      const tiles = makeEuropeMap(30, 20);
      const nations = buildInitialNations();
      nations.germany.money = 420;
      nations.germany.industry = 200;

      const units: Unit[] = [
        // Germany
        createWC3Unit('heavy_tank', 'germany', 14, 6, 2, 'gen_guderian'),
        createWC3Unit('medium_tank', 'germany', 14, 7, 2, 'gen_rommel'),
        createWC3Unit('infantry', 'germany', 12, 6, 3),
        createWC3Unit('motorized_inf', 'germany', 11, 6, 2),
        createWC3Unit('field_artillery', 'germany', 14, 5, 2),
        createWC3Unit('cruiser', 'germany', 11, 3, 1),

        // Poland
        createWC3Unit('infantry', 'poland', 16, 6, 3, 'gen_sikorski'),
        createWC3Unit('armored_car', 'poland', 16, 7, 2),
        createWC3Unit('field_artillery', 'poland', 18, 6, 1),

        // France
        createWC3Unit('infantry', 'france', 9, 7, 3),
        createWC3Unit('medium_tank', 'france', 9, 8, 2, 'gen_degaulle'),
        createWC3Unit('field_artillery', 'france', 8, 7, 2),
        createWC3Unit('cruiser', 'france', 8, 13, 1),

        // UK
        createWC3Unit('infantry', 'uk', 5, 4, 2, 'gen_montgomery'),
        createWC3Unit('battleship', 'uk', 4, 5, 1),
        createWC3Unit('destroyer', 'uk', 6, 5, 2),
        createWC3Unit('medium_tank', 'uk', 21, 17, 2),
        createWC3Unit('infantry', 'uk', 23, 17, 2),

        // Italy
        createWC3Unit('infantry', 'italy', 12, 11, 2, 'gen_messe'),
        createWC3Unit('medium_tank', 'italy', 14, 17, 2),
        createWC3Unit('cruiser', 'italy', 12, 14, 1),

        // USSR
        createWC3Unit('heavy_tank', 'ussr', 25, 6, 2, 'gen_zhukov'),
        createWC3Unit('medium_tank', 'ussr', 21, 7, 2, 'gen_konev'),
        createWC3Unit('infantry', 'ussr', 21, 5, 3),
        createWC3Unit('infantry', 'ussr', 22, 8, 3),
        createWC3Unit('rocket_artillery', 'ussr', 24, 6, 2),
        createWC3Unit('battleship', 'ussr', 21, 2, 1),
      ];

      return {
        tiles,
        units,
        nations,
        turnOrder: ['germany', 'ussr', 'uk', 'france', 'italy', 'poland', 'spain'],
      };
    },
  },
  {
    config: {
      id: 'conquest_1943',
      title: '1943: Turning Point',
      year: 1943,
      subtitle: 'Total War Across Europe & Africa',
      description:
        '1943. Axis forces control France, Poland, and Western Russia. USA & UK prepare the Western liberation while the Red Army launches massive counter-offensives.',
      width: 30,
      height: 20,
      maxTurns: 45,
      playableNations: ['ussr', 'usa', 'uk', 'germany', 'italy'],
    },
    build: () => {
      unitSeq = 1;
      const tiles = makeEuropeMap(30, 20);
      const nations = buildInitialNations();

      // Axis occupies France, Poland, and Minsk/Kiev in 1943
      for (const t of tiles) {
        if (t.nation === 'france' && t.r <= 12) t.nation = 'germany';
        if (t.nation === 'poland') t.nation = 'germany';
        if (t.q >= 20 && t.q <= 23 && t.r >= 5 && t.r <= 10) t.nation = 'germany';
      }
      // USA landing force in Morocco/Atlantic & UK
      tiles[17 * 30 + 6].nation = 'usa';
      tiles[17 * 30 + 5].nation = 'usa';
      tiles[17 * 30 + 6].city!.name = 'Algiers (US HQ)';

      nations.poland.defeated = true;
      nations.france.defeated = true;
      nations.usa.money = 450;
      nations.usa.industry = 220;
      nations.ussr.money = 440;
      nations.ussr.industry = 220;
      nations.germany.money = 460;
      nations.germany.industry = 230;

      const units: Unit[] = [
        // Germany
        createWC3Unit('heavy_tank', 'germany', 23, 6, 3, 'gen_manstein'),
        createWC3Unit('heavy_tank', 'germany', 23, 9, 2, 'gen_guderian'),
        createWC3Unit('medium_tank', 'germany', 8, 7, 2, 'gen_rommel'),
        createWC3Unit('infantry', 'germany', 7, 6, 3),
        createWC3Unit('rocket_artillery', 'germany', 22, 7, 2),
        createWC3Unit('field_artillery', 'germany', 13, 6, 2),

        // USSR
        createWC3Unit('heavy_tank', 'ussr', 26, 6, 3, 'gen_zhukov'),
        createWC3Unit('medium_tank', 'ussr', 26, 9, 3, 'gen_konev'),
        createWC3Unit('rocket_artillery', 'ussr', 27, 9, 2),
        createWC3Unit('infantry', 'ussr', 25, 5, 3),
        createWC3Unit('commando', 'ussr', 25, 10, 2),

        // USA
        createWC3Unit('heavy_tank', 'usa', 7, 17, 2, 'gen_patton'),
        createWC3Unit('infantry', 'usa', 5, 17, 3, 'gen_eisenhower'),
        createWC3Unit('carrier', 'usa', 2, 7, 1),
        createWC3Unit('battleship', 'usa', 2, 6, 1),
        createWC3Unit('medium_tank', 'usa', 3, 4, 2),

        // UK
        createWC3Unit('medium_tank', 'uk', 19, 17, 2, 'gen_montgomery'),
        createWC3Unit('commando', 'uk', 5, 4, 2),
        createWC3Unit('battleship', 'uk', 4, 5, 1),
        createWC3Unit('cruiser', 'uk', 21, 15, 1),

        // Italy
        createWC3Unit('infantry', 'italy', 12, 12, 3, 'gen_messe'),
        createWC3Unit('medium_tank', 'italy', 13, 17, 2),
      ];

      return {
        tiles,
        units,
        nations,
        turnOrder: ['usa', 'uk', 'ussr', 'germany', 'italy', 'spain'],
      };
    },
  },
];
