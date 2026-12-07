// Kozponti jatek-adatok. Szinte minden balansz-ertek innen jon,
// igy egy helyen lehet hangolni a jatekot.

export const TILE = 32;                 // egy mezo merete pixelben
// IZOMETRIKUS vetites (mint a Hay Day): a racs 45 fokkal el van forgatva,
// a mezok rombusz alakuak. Egy mezo kepernyo-szelessege TILE_W, magassaga
// TILE_W * VIEW.pitch (0.5 = klasszikus 2:1 izo).
export const TILE_W = 64;              // egy mezo szelessege a kepernyon
export const VIEW = { pitch: 0.5 };    // 2:1 klasszikus izometria — fix

// vilag -> kepernyo (kozeppont-alapu izometrikus vetites)
export function isoX(wx, wy) { return (wx - wy) * (TILE_W / 2); }
export function isoY(wx, wy) { return (wx + wy) * (TILE_W * VIEW.pitch / 2); }

// kepernyo -> vilag
export function unIso(sx, sy) {
  const a = sx / (TILE_W / 2);
  const b = sy / (TILE_W * VIEW.pitch / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}
export const MAP_SIZE = 144;            // palya merete mezoben (negyzet, elore legeneralt)

// Nyers (a foldbol) es keszaru (uzemekben keszul)
export const RAW_KINDS = ['food', 'wood', 'gold', 'stone', 'ore'];
export const CROP_KINDS = ['wheat', 'corn'];
export const CRAFT_KINDS = ['metal', 'bread', 'cloth'];
export const SEED_KINDS = ['wheatSeed', 'cornSeed'];
export const RESOURCE_KINDS = [...RAW_KINDS, ...CROP_KINDS, ...CRAFT_KINDS, ...SEED_KINDS];

export const RESOURCE_LABEL = {
  food: 'Élelem',
  wood: 'Fa',
  gold: 'Arany',
  stone: 'Kő',
  ore: 'Érc',
  metal: 'Fém',
  bread: 'Kenyér',
  cloth: 'Szövet',
  wheat: 'Búza',
  corn: 'Kukorica',
  wheatSeed: 'Búzamag',
  cornSeed: 'Kukoricamag',
};

export const RESOURCE_ICON = {
  food: '🍖',
  wood: '🌳',
  gold: '🪙',
  stone: '🪨',
  ore: '🟤',
  metal: '🔩',
  bread: '🍞',
  cloth: '🧵',
  wheat: '🌾',
  corn: '🌽',
  wheatSeed: '🌱',
  cornSeed: '🌱',
};

export const TERRAIN = { GRASS: 0, WATER: 1, SAND: 2, DIRT: 3 };

// Nyersanyag-lelohelyek a palyan
// `regrow`: ennyi masodperc mulva no ki ujra a kivagott lelohely helyen
// (null = nem ujul meg). A banyak veglegesen kimerulnek.
export const NODE_TYPES = {
  tree:  { res: 'wood',  amount: 140, radius: 0.46, label: 'Fa',        regrow: 600 },
  berry: { res: 'food',  amount: 130, radius: 0.40, label: 'Bogyós',    regrow: null },
  deer:  { res: 'food',  amount: 220, radius: 0.42, label: 'Vad',       regrow: null },
  gold:  { res: 'gold',  amount: 420, radius: 0.44, label: 'Aranyérc',  regrow: null },
  ore:   { res: 'ore',   amount: 400, radius: 0.44, label: 'Érctelep',   regrow: null },
  stone: { res: 'stone', amount: 420, radius: 0.44, label: 'Kőszikla',  regrow: null },
};

export const SPROUT_TIME = 12; // ennyi ido alatt no teljes mereture a csemete

// --------------------------------------------------------------- szintek

// Egy egyseg vagy epulet 5 szintet erhet el; ennyi tapasztalat kell hozza.
export const XP_LEVELS = [0, 45, 120, 240, 420];
export const MAX_LEVEL = XP_LEVELS.length;

// Szintenkenti szazalekos bonusz
export const LEVEL_GAIN = {
  rate: 0.14,   // gyujtes / munka sebessege
  speed: 0.05,  // jaras
  hp: 0.12,
  atk: 0.15,
};

export function levelOf(xp) {
  let lvl = 1;
  for (let i = 1; i < XP_LEVELS.length; i++) if (xp >= XP_LEVELS[i]) lvl = i + 1;
  return lvl;
}

export function xpToNext(xp) {
  const lvl = levelOf(xp);
  if (lvl >= MAX_LEVEL) return null;
  const from = XP_LEVELS[lvl - 1], to = XP_LEVELS[lvl];
  return { from, to, pct: (xp - from) / (to - from) };
}

// --------------------------------------------------------------- egysegek

export const UNITS = {
  hero: {
    key: 'hero', name: 'Hős', icon: '🦸', unique: true,
    hp: 240, speed: 3.1, atk: 16, armor: 4, range: 1.0, rate: 1.2, los: 10,
    radius: 0.38, gatherRate: 2.8, buildRate: 2.2,
    direct: true,       // amit kitermel, azonnal a keszletbe kerul
    respawn: 25,        // ennyi masodperc mulva ter vissza a varoshazan
    desc: 'A királyságod alapítója. Bárhonnan gyűjt, épít és harcol is. Ha elesik, a Városházán éled újra.',
  },
  citizen: {
    key: 'citizen', name: 'Lakos', icon: '🧑‍🌾', civilian: true,
    hp: 55, speed: 2.4, atk: 3, armor: 0, range: 0.9, rate: 1.4, los: 6,
    radius: 0.30, gatherRate: 1.05, capacity: 10, buildRate: 1.0,
    xpPerTrip: 5,
    desc: 'Termelő épületekben dolgozik. Nem harcol, de minden kitermeléssel tapasztalatot szerez.',
  },
  // Mar nem lehet kepezni: a tereprendezest barmelyik lakos es a Hos elvegzi.
  // A leiras azert marad, hogy a REGI mentesekben levo egysegek betoltodjenek.
  landscaper: {
    key: 'landscaper', name: 'Tereprendező', icon: '🌱', civilian: true,
    hp: 80, speed: 2.6, atk: 2, armor: 1, range: 0.9, rate: 1.5, los: 7,
    radius: 0.31, buildRate: 1.0, terraformer: true,
    cost: { food: 40, gold: 20 }, trainTime: 14,
    desc: 'Fát és követ ültet vagy bont. Nem harcol és nem gyűjt, de te irányítod.',
  },
  soldier: {
    key: 'soldier', name: 'Katona', icon: '⚔️',
    hp: 120, speed: 2.3, atk: 13, armor: 3, range: 0.95, rate: 1.35, los: 8,
    radius: 0.33, cost: { food: 70 }, trainTime: 16,
    taxer: true, xpPerTax: 7, xpPerKill: 25,
    desc: 'Adót szed a házaktól és védi a várost. Nyersanyagot nem gyűjt. Csak élelembe kerül.',
  },
  archer: {
    key: 'archer', name: 'Íjász', icon: '🏹',
    hp: 70, speed: 2.4, atk: 10, armor: 1, range: 5.2, rate: 1.7, los: 9,
    radius: 0.30, cost: { food: 45, wood: 30, gold: 25 }, trainTime: 19,
    projectile: true, taxer: true, xpPerTax: 7, xpPerKill: 25,
    desc: 'Távolról sebez. Adót is szed. Városháza 2. szinttől.',
  },
  knight: {
    key: 'knight', name: 'Lovag', icon: '🐎',
    hp: 190, speed: 3.2, atk: 20, armor: 5, range: 1.0, rate: 1.4, los: 9,
    radius: 0.37, cost: { food: 90, gold: 70 }, trainTime: 26,
    taxer: true, xpPerTax: 7, xpPerKill: 30,
    desc: 'Gyors, nehéz páncélos roham. Városháza 3. szinttől.',
  },
};

// --------------------------------------------------------------- epuletek
//
// levels[0] = az alapszint. A tobbi elem `cost` es `time` mezoje a
// KOVETKEZO szintre lepes ara es ideje.

export const BUILDINGS = {
  townhall: {
    key: 'townhall', name: 'Városháza', icon: '🏛️', size: 3,
    hp: 1000, cost: {}, buildTime: 40,
    dropoff: true, unique: true, los: 10, free: true,
    levels: [
      { soldierCap: 6,  trains: ['soldier'], hp: 1000, storage: 200 },
      { soldierCap: 12, trains: ['soldier', 'archer'], hp: 1400, storage: 350,
        cost: { wood: 260, stone: 130, gold: 70 }, time: 34 },
      { soldierCap: 20, trains: ['soldier', 'archer', 'knight'], hp: 1900, storage: 500,
        cost: { wood: 420, stone: 240, gold: 190 }, time: 48 },
    ],
    desc: 'A királyság szíve — ingyen felépíthető. Itt képzed a katonákat, ide jár be az adó, és ez adja az első raktárhelyet.',
  },
  house: {
    key: 'house', name: 'Ház', icon: '🏠', size: 2,
    hp: 260, cost: { wood: 60 }, buildTime: 15, los: 5,
    citizenCost: { food: 20 }, citizenTime: 13,
    levels: [
      // szintenkent pontosan egy lakossal tobb fer be
      { citizens: 1, tax: 0.30, taxCap: 18, hp: 260 },
      { citizens: 2, tax: 0.55, taxCap: 30, hp: 380, cost: { wood: 110, stone: 30 }, time: 18 },
      { citizens: 3, tax: 0.85, taxCap: 46, hp: 520, cost: { wood: 190, stone: 90, gold: 60 }, time: 26 },
    ],
    desc: 'Lakóhely: 1. szinten 1, 2. szinten 2, 3. szinten 3 lakos. Adót is termel, amit a katonák beszednek.',
  },
  storehouse: {
    key: 'storehouse', name: 'Raktár', icon: '📦', size: 2,
    hp: 320, cost: { wood: 80 }, buildTime: 20, los: 5,
    levels: [
      { storage: 250, hp: 320 },
      { storage: 450, hp: 460, cost: { wood: 130, stone: 40 }, time: 20 },
      { storage: 750, hp: 620, cost: { wood: 220, stone: 110, gold: 60 }, time: 28 },
    ],
    desc: 'Megemeli, mennyi nyersanyagot tudsz tárolni. Enélkül hamar megtelik a készleted!',
  },
  lumberjack: {
    key: 'lumberjack', name: 'Fakitermelő', icon: '🪓', size: 2,
    hp: 300, cost: { wood: 50 }, buildTime: 18, los: 6,
    work: { res: 'wood', radius: 13 },
    levels: [
      { workers: 2, rate: 1.0, hp: 300 },
      { workers: 3, rate: 1.3, hp: 420, cost: { wood: 90, stone: 25 }, time: 18 },
      { workers: 4, rate: 1.65, hp: 560, cost: { wood: 160, stone: 70, gold: 45 }, time: 26 },
    ],
    desc: 'A lakosok a közeli fákat vágják ki. Erdő mellé építsd!',
  },
  quarry: {
    key: 'quarry', name: 'Kőbánya', icon: '⛏️', size: 2,
    hp: 340, cost: { wood: 65, stone: 15 }, buildTime: 20, los: 6,
    work: { res: 'stone', radius: 12 },
    levels: [
      { workers: 2, rate: 1.0, hp: 340 },
      { workers: 3, rate: 1.3, hp: 470, cost: { wood: 100, stone: 40 }, time: 20 },
      { workers: 4, rate: 1.65, hp: 610, cost: { wood: 170, stone: 90, gold: 50 }, time: 28 },
    ],
    desc: 'Kősziklákat fejt a környéken. Kőlelőhely mellé építsd!',
  },
  hunter: {
    key: 'hunter', name: 'Vadászház', icon: '🏹', size: 2,
    hp: 280, cost: { wood: 45 }, buildTime: 16, los: 7,
    work: { res: 'food', radius: 15 },
    levels: [
      { workers: 2, rate: 1.0, hp: 280 },
      { workers: 3, rate: 1.3, hp: 400, cost: { wood: 85, stone: 25 }, time: 17 },
      { workers: 4, rate: 1.65, hp: 530, cost: { wood: 150, stone: 65, gold: 45 }, time: 25 },
    ],
    desc: 'Vadat és bogyót gyűjt a környékről. Vad és bozótos mellé építsd!',
  },
  field: {
    key: 'field', name: 'Szántóföld', icon: '🌱', size: 1,
    hp: 60, cost: {}, buildTime: 3, los: 2,
    farmland: true,
    levels: [{ hp: 60 }],
    desc: 'Egy kocka termőföld — ingyenes, de a falu szintje szabja meg, hányat tarthatsz. Vess bele magot, és ha beérik, a lakosok learatják.',
  },
  goldmine: {
    key: 'goldmine', name: 'Aranybánya', icon: '💰', size: 2,
    hp: 360, cost: { wood: 90, stone: 45 }, buildTime: 24, los: 6,
    work: { res: 'gold', radius: 11 },
    levels: [
      { workers: 2, rate: 1.0, hp: 360 },
      { workers: 3, rate: 1.3, hp: 500, cost: { wood: 130, stone: 70 }, time: 22 },
      { workers: 4, rate: 1.65, hp: 650, cost: { wood: 210, stone: 130, gold: 60 }, time: 30 },
    ],
    desc: 'Aranyércet fejt. Az adó mellett a második aranyforrásod.',
  },
  fence: {
    key: 'fence', name: 'Kerítés', icon: '🚧', size: 1,
    hp: 140, cost: { wood: 8 }, buildTime: 3, los: 2, hidden: true,
    levels: [{ hp: 140 }],
    desc: 'Egy mezőt elzáró palánk.',
  },
  mine: {
    key: 'mine', name: 'Bánya', icon: '🕳️', size: 2,
    hp: 380, cost: { wood: 80, stone: 40 }, buildTime: 24, los: 6,
    work: { res: 'ore', radius: 12 },
    levels: [
      { workers: 2, rate: 1.0, hp: 380 },
      { workers: 3, rate: 1.3, hp: 520, cost: { wood: 120, stone: 60 }, time: 22 },
      { workers: 4, rate: 1.65, hp: 660, cost: { wood: 200, stone: 120, gold: 50 }, time: 30 },
    ],
    desc: 'Ércet fejt a közeli érctelepekből. Az érc a Kohó alapanyaga.',
  },
  smelter: {
    key: 'smelter', name: 'Kohó', icon: '🔥', size: 2,
    hp: 360, cost: { wood: 90, stone: 40 }, buildTime: 26, los: 6,
    work: { craft: true },
    recipes: [
      { key: 'metal', name: 'Fém', icon: '🔩', in: { ore: 2, wood: 1 }, out: 'metal', amount: 1, time: 8 },
      { key: 'ingot', name: 'Öntvény eladása', icon: '🪙', in: { metal: 1 }, out: 'gold', amount: 30, time: 10 },
    ],
    levels: [
      { workers: 2, rate: 1.0, hp: 360 },
      { workers: 3, rate: 1.35, hp: 500, cost: { wood: 130, stone: 70 }, time: 22 },
      { workers: 4, rate: 1.75, hp: 640, cost: { wood: 210, stone: 130, gold: 60 }, time: 30 },
    ],
    desc: 'Ércből és fából fémet olvaszt. A fém a legértékesebb alapanyag.',
  },
  bakery: {
    key: 'bakery', name: 'Pékség', icon: '🍞', size: 2,
    hp: 300, cost: { wood: 80, stone: 20 }, buildTime: 22, los: 5,
    work: { craft: true },
    recipes: [
      { key: 'bread', name: 'Kenyér', icon: '🍞', in: { wheat: 3, wood: 1 }, out: 'bread', amount: 1, time: 7 },
      { key: 'flour', name: 'Őrlés', icon: '🍲', in: { wheat: 2 }, out: 'food', amount: 9, time: 6 },
      { key: 'grits', name: 'Kukoricakása', icon: '🥣', in: { corn: 2 }, out: 'food', amount: 16, time: 8 },
    ],
    levels: [
      { workers: 2, rate: 1.0, hp: 300 },
      { workers: 3, rate: 1.35, hp: 430, cost: { wood: 120, stone: 40 }, time: 20 },
      { workers: 4, rate: 1.75, hp: 570, cost: { wood: 190, stone: 90, metal: 20 }, time: 28 },
    ],
    desc: 'Búzából kenyeret süt, vagy élelmet őröl. Kukoricából kása lesz.',
  },
  loom: {
    key: 'loom', name: 'Takácsműhely', icon: '🧵', size: 2,
    hp: 300, cost: { wood: 85 }, buildTime: 22, los: 5,
    work: { craft: true },
    recipes: [
      { key: 'cloth', name: 'Szövet', icon: '🧵', in: { wheat: 1, wood: 2 }, out: 'cloth', amount: 1, time: 8 },
      { key: 'clothes', name: 'Ruha eladása', icon: '🪙', in: { cloth: 2 }, out: 'gold', amount: 45, time: 11 },
    ],
    levels: [
      { workers: 2, rate: 1.0, hp: 300 },
      { workers: 3, rate: 1.35, hp: 430, cost: { wood: 130, stone: 40 }, time: 20 },
      { workers: 4, rate: 1.75, hp: 570, cost: { wood: 200, stone: 90, metal: 20 }, time: 28 },
    ],
    desc: 'Gyapjúból és rostból szövetet készít — ettől elégedettebbek a lakosok.',
  },
  bistro: {
    key: 'bistro', name: 'Bisztró', icon: '🍽️', size: 2,
    hp: 320, cost: { wood: 110, stone: 40 }, buildTime: 26, los: 6,
    work: { craft: true },
    recipes: [
      { key: 'lunch', name: 'Ebéd', icon: '🍽️', in: { bread: 1 }, out: 'gold', amount: 16, time: 8 },
      { key: 'dinner', name: 'Vacsora', icon: '🍲', in: { bread: 1, cloth: 1 }, out: 'gold', amount: 34, time: 11 },
    ],
    serves: 16,
    levels: [
      { workers: 2, rate: 1.0, hp: 320 },
      { workers: 3, rate: 1.4, hp: 460, cost: { wood: 150, stone: 70, metal: 15 }, time: 24 },
      { workers: 4, rate: 1.8, hp: 610, cost: { wood: 240, stone: 130, metal: 45 }, time: 32 },
    ],
    desc: 'Kenyeret ad el a lakóknak — arany jön be tőle, és jókedvre deríti a környéket.',
  },
  restaurant: {
    key: 'restaurant', name: 'Étterem', icon: '🍷', size: 3,
    hp: 520, cost: { wood: 200, stone: 90, metal: 30 }, buildTime: 36, los: 7,
    work: { craft: true },
    recipes: [
      { key: 'menu', name: 'Menü', icon: '🍷', in: { bread: 1, cloth: 1 }, out: 'gold', amount: 45, time: 11 },
      { key: 'feast', name: 'Lakoma', icon: '🎉', in: { bread: 2, cloth: 1, metal: 1 }, out: 'gold', amount: 110, time: 16 },
    ],
    serves: 24, needsHall: 2,
    levels: [
      { workers: 3, rate: 1.0, hp: 520 },
      { workers: 4, rate: 1.4, hp: 700, cost: { wood: 280, stone: 160, metal: 60 }, time: 34 },
      { workers: 5, rate: 1.85, hp: 900, cost: { wood: 420, stone: 260, metal: 120 }, time: 44 },
    ],
    desc: 'Elegáns vendéglő: kenyérből és szövetből komoly aranybevétel. Városháza 2. szint kell hozzá.',
  },
  tower: {
    key: 'tower', name: 'Őrtorony', icon: '🗼', size: 2,
    hp: 520, cost: { wood: 40, stone: 90 }, buildTime: 24, los: 10,
    levels: [
      { atk: 12, range: 7.0, rate: 1.6, hp: 520 },
      { atk: 17, range: 8.0, rate: 1.5, hp: 720, cost: { wood: 70, stone: 150 }, time: 22 },
      { atk: 24, range: 9.0, rate: 1.35, hp: 950, cost: { wood: 130, stone: 260, gold: 90 }, time: 30 },
    ],
    desc: 'Magától lő a közeledő ellenségre.',
  },
};

// Epitheto epuletek sorrendje a menuben
export const BUILD_MENU = [
  'townhall', 'house', 'storehouse', 'lumberjack', 'quarry', 'hunter', 'goldmine',
  'field', 'mine', 'smelter', 'bakery', 'loom', 'bistro', 'restaurant', 'tower',
];


// Termelo epuletek (ide lehet lakost beosztani)
export const WORKPLACES = [
  'lumberjack', 'quarry', 'hunter', 'goldmine', 'mine',
  'smelter', 'bakery', 'loom', 'bistro', 'restaurant',
];

// Egy menetben legfeljebb ennyi falu fer el ugyanabban a vilagban.
export const MAX_PLAYERS = 5;

export const PLAYERS = [
  { id: 0, name: 'Kék falu',   color: '#4a90ff', dark: '#1b4b9e' },
  { id: 1, name: 'Vörös falu', color: '#ff5a4a', dark: '#93261a' },
  { id: 2, name: 'Zöld falu',  color: '#5fce6a', dark: '#227a2c' },
  { id: 3, name: 'Sárga falu', color: '#f2c14e', dark: '#a2750f' },
  { id: 4, name: 'Lila falu',  color: '#b57ae0', dark: '#6a3596' },
];

export const START_RESOURCES = {
  food: 40, wood: 40, gold: 0, stone: 10, ore: 0,
  wheat: 0, corn: 0, metal: 0, bread: 0, cloth: 0,
  wheatSeed: 2, cornSeed: 1,      // ennyi vetomaggal indulsz
};

export const GATHER_REACH = 0.95;
export const DROPOFF_REACH = 1.0;
export const BUILD_REACH = 1.0;
// A Tereprendezo munkai. `cost` = azonnal levonva a parancsnal (megszakitaskor
// visszajar), `time` = ennyi masodpercig dolgozik a helyszinen.
export const TERRAFORM = {
  plantTree: {
    key: 'plantTree', name: 'Fa ültetése', icon: '🌱', kind: 'node', node: 'tree',
    cost: { gold: 15 }, time: 4, place: true,
    desc: 'Új fát ültet egy szabad mezőre. Csemeteként indul, majd felnő.',
  },
  removeTree: {
    key: 'removeTree', name: 'Fa kivágása', icon: '🪓', kind: 'node', node: 'tree',
    cost: {}, time: 3, place: false,
    desc: 'Végleg eltávolít egy fát — a mező szabaddá válik, és nem nő vissza.',
  },
  placeStone: {
    key: 'placeStone', name: 'Kő lerakása', icon: '🪨', kind: 'node', node: 'stone',
    cost: { gold: 25 }, time: 6, place: true,
    desc: 'Kősziklát telepít: kőforrás a Kőbányának, egyben útakadály is.',
  },
  removeStone: {
    key: 'removeStone', name: 'Kő elbontása', icon: '⛏️', kind: 'node', node: 'stone',
    cost: {}, time: 5, place: false,
    desc: 'Elbontja a kősziklát, felszabadítva a mezőt.',
  },
  buildPath: {
    key: 'buildPath', name: 'Járda építése', icon: '🛣️', kind: 'path',
    cost: { stone: 3, gold: 2 }, time: 1.6, place: true,
    desc: 'Kikövezett út: aki rajta jár, jóval gyorsabban halad.',
  },
  removePath: {
    key: 'removePath', name: 'Járda bontása', icon: '🧹', kind: 'path',
    cost: {}, time: 1.0, place: false,
    desc: 'Felszedi a burkolatot.',
  },
  buildFence: {
    key: 'buildFence', name: 'Kerítés építése', icon: '🚧', kind: 'fence',
    cost: { wood: 8, gold: 2 }, time: 2.5, place: true,
    desc: 'Egy mezőt elzáró palánk. Az ellenség szét tudja verni.',
  },
  removeFence: {
    key: 'removeFence', name: 'Kerítés bontása', icon: '🧰', kind: 'fence',
    cost: {}, time: 1.6, place: false,
    desc: 'Elbontja a kerítést.',
  },
};

// Meddig terjed a birodalmad? Csak a sajat teruleteden epithetsz.
// Minden sajat epulet kiterjeszti a hatart, a Varoshaza a legjobban.
export const TERRITORY = {
  townhall: 26,
  tower: 16,
  storehouse: 11,
  default: 9,
  fence: 4,
};

// A jardan ennyiszer gyorsabban halad mindenki
export const PATH_SPEED = 1.5;

// Egy teljes nap ennyi masodperc. A napszakok a nap szazalekaban:
// hajnal -> nappal -> alkonyat -> ejszaka.
// 1 jatekperc = 1 valos masodperc. Igy 24 jatekora = 1440 masodperc = 24 perc,
// es az ora ugy jar, mint egy igazi — csak hatvanszor gyorsabban.
export const DAY_LENGTH = 1440;
export const NIGHT_DARKNESS = 0.58;  // ennyire sotetedik be teljes ejjel
export const NIGHT_WORK = 0.78;      // ejjel ennyiszeres a munkatempo
export const NIGHT_SIGHT = 0.6;      // ejjel ennyiszeres a latotavolsag

// A nap tobb mint fele vilagos: az ejszaka alatt a lakosok alszanak, azt nem
// erdemes hosszura nyujtani. 20 perces nap eseten ~11 perc nappal, ~5 ejjel.
export const DAY_PHASES = [
  { key: 'dawn',  at: 0.00, name: 'Hajnal',   icon: '🌅' },
  { key: 'day',   at: 0.10, name: 'Nappal',   icon: '☀️' },
  { key: 'dusk',  at: 0.56, name: 'Alkonyat', icon: '🌇' },
  { key: 'night', at: 0.72, name: 'Éjszaka',  icon: '🌙' },
];

// Lagy be- es kifutas, hogy a hajnal es az alkonyat ne toresekkel valtson.
function ease(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

// 0 = teljes vilagossag, 1 = legsotetebb ejszaka.
// FONTOS: a nap VEGEN is sotet van, mert a kovetkezo nap hajnallal indul —
// kulonben a 0.999 -> 0 hataron a keperyo villanna egyet.
export function darknessAt(progress) {
  const p = ((progress % 1) + 1) % 1;
  if (p < 0.10) return 1 - ease(p / 0.10);       // hajnal: sotetbol vilagosba
  if (p < 0.56) return 0;                        // nappal
  if (p < 0.72) return ease((p - 0.56) / 0.16);  // alkonyat: sotetedik
  return 1;                                      // ejszaka a nap vegeig
}

// A nap allasa oraban. Ugy toljuk el, hogy a napszakok ertelmes idore
// essenek: hajnal ~05:00, nappal ~07:00-16:00, alkonyat 16-19, ejszaka utana.
// (A jatek nem 0:00-kor indul, hanem reggel — ezert nem 0-tol szamolunk.)
export const CLOCK_OFFSET = 5;

export function clockAt(progress) {
  const p = ((progress % 1) + 1) % 1;
  const hours = (p * 24 + CLOCK_OFFSET) % 24;
  const h = Math.floor(hours);
  const m = Math.floor((hours - h) * 60);
  return { h, m, text: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` };
}

export function phaseAt(progress) {
  const p = ((progress % 1) + 1) % 1;
  let cur = DAY_PHASES[0];
  for (const ph of DAY_PHASES) if (p >= ph.at) cur = ph;
  return cur;
}

// Mire vagyik egy lakos? Minden teljesult igeny emeli az elegedettseget,
// az pedig a munkatempot es a lakosnovekedes sebesseget.
export const NEEDS = [
  { key: 'food',    icon: '🍖', label: 'Élelem',
    wish: 'Legyen mindig élelem a raktárban' },
  { key: 'job',     icon: '🛠️', label: 'Munka',
    wish: 'Munkát szeretne — építs termelő épületet, vagy adj neki helyet' },
  { key: 'home',    icon: '🏠', label: 'Kényelmes otthon',
    wish: 'Fejleszd a Házat legalább 2. szintre' },
  { key: 'safety',  icon: '🛡️', label: 'Biztonság',
    wish: 'Katona vagy Őrtorony kellene a ház közelébe' },
  { key: 'comfort', icon: '🛣️', label: 'Járda',
    wish: 'Vezessen járda a házhoz (Tereprendezés)' },
  { key: 'luxury', icon: '🍽️', label: 'Ellátás',
    wish: 'Legyen a közelben Bisztró vagy Étterem, és szövet a raktárban' },
];

export const MOODS = [
  { min: 0.85, icon: '😀', label: 'Boldog' },
  { min: 0.65, icon: '🙂', label: 'Elégedett' },
  { min: 0.45, icon: '😐', label: 'Tűrhető' },
  { min: 0.25, icon: '🙁', label: 'Elégedetlen' },
  { min: -1,   icon: '😡', label: 'Dühös' },
];

export function moodOf(happiness) {
  return MOODS.find((m) => happiness >= m.min) || MOODS[MOODS.length - 1];
}

// Elelem-fogyasztas: lakosonkent ennyi masodpercenkent. Ha elfogy az elelem,
// a lakosok ehezni kezdenek es meghalnak.
export const FOOD_PER_CITIZEN = 0.035;
export const STARVE_INTERVAL = 10;

export const TAX_MIN = 5;      // ennyi adotol indul el a katona
// Vetheto novenyek. `time` = erlelesi ido masodpercben, `yield` = termes,
// `seeds` = visszakapott vetomag.
export const CROPS = {
  wheat: {
    key: 'wheat', name: 'Búza', icon: '🌾', seed: 'wheatSeed',
    time: 60, yield: 2, seeds: 2,
    desc: '1 perc alatt beérik, 2 búzát és 2 magot ad — magától szaporodik.',
  },
  corn: {
    key: 'corn', name: 'Kukorica', icon: '🌽', seed: 'cornSeed',
    time: 300, yield: 2, seeds: 1,
    desc: '5 perc alatt érik be, 2 kukoricát és 1 magot ad. Értékesebb alapanyag.',
  },
};

// ---------------------------------------------------------------- falu szint
// A telepules osszesitett szintje. XP-t minden hasznos tettert kapsz:
// betakaritas, kitermeles, epites, gyartas, uj lakos.
// A falu szintjei 1500-ig.
//
// A szerkezet:
//   * 1-49. szint: fokozatosan draguló lépcső — ez adja a jatek elso oráit,
//   * 50-500. szint: minden kovetkezo szint 11 000-rel tobbe kerul,
//   * 500 folott: minden kovetkezo szint 20 000-rel tobbe kerul.
//
// `XP_SCALE` egyetlen szammal hangolja az egeszet a jatek XP-termelesehez:
// 1 = az eredeti nagysagrend.
export const XP_SCALE = 1;

export const VILLAGE_MAX = 1500;

// A szerkezet a Hay Day-e, a SZAMOK viszont a mi jatekunkhoz vannak szabva.
// Az eredeti ertekek (157 000 / 11 000 / 20 000) ott mukodnek, mert ott sokkal
// tobb XP terem; nalunk egy falu kb. 3 000 XP-t hoz orankent, es azokkal a
// szamokkal az 500. szint 46 EV lenne. Ezek az ertekek ~10-szer kisebbek.
const L50_STEP = 15000;       // az 50. szintrol az 51-re ennyi kell
const STEP_50_500 = 1000;     // 50 es 500 kozott ennyivel no szintenkent
const STEP_500_UP = 2000;     // 500 folott ennyivel

// Az eredeti Hay Day-ertekek, ha vissza akarnad allitani:
//   L50_STEP = 157000, STEP_50_500 = 11000, STEP_500_UP = 20000

// Egy szintlepes koltsege az L. szinten
export function levelStep(L) {
  if (L >= 500) return Math.round((L50_STEP + STEP_50_500 * 450 + STEP_500_UP * (L - 500)) * XP_SCALE);
  if (L >= 50) return Math.round((L50_STEP + STEP_50_500 * (L - 50)) * XP_SCALE);
  // 1-49: mertani lepcso, ami pont a 157 000-be fut bele az 50. szinten
  const ratio = Math.pow(L50_STEP / 120, 1 / 49);
  return Math.round(120 * Math.pow(ratio, L - 1) * XP_SCALE);
}

// VILLAGE_XP[n] = ennyi osszes tapasztalat kell az (n+1). szinthez
export const VILLAGE_XP = (() => {
  const out = [0];
  for (let L = 1; L < VILLAGE_MAX; L++) out.push(out[L - 1] + levelStep(L));
  return out;
})();

export const VILLAGE_XP_GAIN = {
  harvest: 12,      // egy beert parcella learatasa
  gather: 1,        // egy adag nyersanyag beszallitasa
  build: 25,        // egy elkeszult epulet
  craft: 6,         // egy legyartott termek
  citizen: 20,      // uj lakos
};

// Hany parcellat tarthatsz. 1. szinten 5, az 5.-en 8, a 10.-en 13 —
// onnantol minden 25. szint hoz meg egyet, legfeljebb 60-ig.
export const FIELD_SLOTS = [
  { level: 1, slots: 5 },
  { level: 5, slots: 8 },
  { level: 10, slots: 13 },
];
export const FIELD_STEP = 25;       // ennyi szintenkent +1 parcella a 10. felett
export const FIELD_SLOTS_MAX = 60;

export function fieldCap(level) {
  if (level < 5) return 5;
  if (level < 10) return 8;
  const extra = Math.floor((level - 10) / FIELD_STEP);
  return Math.min(FIELD_SLOTS_MAX, 13 + extra);
}

// A kovetkezo parcella-bovites (null, ha mar nem jon tobb)
export function nextFieldUnlock(level) {
  const now = fieldCap(level);
  if (now >= FIELD_SLOTS_MAX) return null;
  if (level < 5) return { level: 5, slots: 8 };
  if (level < 10) return { level: 10, slots: 13 };
  // a 10. felett minden FIELD_STEP-edik szint hoz egyet — szamoljuk ki,
  // ne vegigprobalgassuk (ez a HUD-ban masodpercenkent tobbszor lefut)
  const at = 10 + (Math.floor((level - 10) / FIELD_STEP) + 1) * FIELD_STEP;
  return at > VILLAGE_MAX ? null : { level: at, slots: fieldCap(at) };
}

export function villageXpToNext(level) {
  if (level >= VILLAGE_MAX) return 0;
  return VILLAGE_XP[level] - VILLAGE_XP[level - 1];
}

export function villageLevelOf(xp) {
  let lv = 1;
  for (let i = 1; i < VILLAGE_XP.length; i++) if (xp >= VILLAGE_XP[i]) lv = i + 1;
  return lv;
}

export const CRAFT_SLOTS_START = 2;   // ennyi gyartohely van alapbol
export const CRAFT_SLOTS_MAX = 7;     // eddig lehet bovíteni

export const BASE_STORAGE = 120; // ennyi fer el epuletek nelkul (nyersanyagonkent)
