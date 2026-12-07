// A JATEK TARTALMANAK forditasa.
//
// Az epuletek, egysegek, nyersanyagok neveit a kod sok helyen `def.name` es
// `def.desc` alakban olvassa. Ahelyett, hogy mindenhova `t()` hivast tennenk,
// nyelvvaltaskor egyszeruen RAVETJUK a szotarat a constants.js objektumaira.
// A magyar az alap: azt az elso hivasnal lementjuk, es oda tudunk visszaterni.

import {
  BUILDINGS, UNITS, CROPS, TERRAFORM, NEEDS, MOODS, RESOURCE_LABEL, PLAYERS,
} from '../game/constants.js';

// Az eredeti (magyar) szovegek — az elso alkalmazaskor toltjuk fel.
let original = null;

function capture() {
  if (original) return;
  original = {
    buildings: {}, units: {}, crops: {}, terraform: {}, recipes: {},
    needs: NEEDS.map((n) => ({ label: n.label, wish: n.wish })),
    moods: MOODS.map((m) => m.label),
    resources: { ...RESOURCE_LABEL },
    players: PLAYERS.map((p) => p.name),
  };
  for (const k in BUILDINGS) {
    original.buildings[k] = { name: BUILDINGS[k].name, desc: BUILDINGS[k].desc };
    if (BUILDINGS[k].recipes) {
      original.recipes[k] = BUILDINGS[k].recipes.map((r) => r.name);
    }
  }
  for (const k in UNITS) original.units[k] = { name: UNITS[k].name, desc: UNITS[k].desc };
  for (const k in CROPS) original.crops[k] = { name: CROPS[k].name, desc: CROPS[k].desc };
  for (const k in TERRAFORM) original.terraform[k] = { name: TERRAFORM[k].name, desc: TERRAFORM[k].desc };
}

const EN = {
  buildings: {
    townhall: {
      name: 'Town Hall',
      desc: 'The heart of your kingdom — free to build. Train soldiers here, collect taxes, and get your first storage space.',
    },
    house: {
      name: 'House',
      desc: 'Home for 1 citizen at level 1, 2 at level 2, 3 at level 3. Also produces tax for your soldiers to collect.',
    },
    storehouse: {
      name: 'Storehouse',
      desc: 'Raises how much you can store. Without it your stockpile fills up fast.',
    },
    lumberjack: {
      name: 'Woodcutter',
      desc: 'Citizens fell nearby trees. Build it next to a forest.',
    },
    quarry: {
      name: 'Quarry',
      desc: 'Cuts stone from nearby rocks. Build it next to a stone deposit.',
    },
    hunter: {
      name: "Hunter's Lodge",
      desc: 'Gathers game and berries from the area. Build it near deer and bushes.',
    },
    field: {
      name: 'Field',
      desc: 'A single plot of farmland — free, but your village level decides how many you may keep. Sow a seed, and once it ripens your citizens harvest it.',
    },
    goldmine: {
      name: 'Gold Mine',
      desc: 'Digs gold ore. Your second source of gold besides taxes.',
    },
    fence: { name: 'Fence', desc: 'A palisade that blocks one tile.' },
    mine: {
      name: 'Mine',
      desc: 'Digs ore from nearby deposits. Ore feeds the Smelter.',
    },
    smelter: {
      name: 'Smelter',
      desc: 'Melts ore and wood into metal — your most valuable material.',
    },
    bakery: {
      name: 'Bakery',
      desc: 'Bakes bread from wheat, or mills it into food. Corn becomes porridge.',
    },
    loom: {
      name: 'Weaving Shed',
      desc: 'Turns fibre into cloth — it makes your citizens happier.',
    },
    bistro: {
      name: 'Bistro',
      desc: 'Sells bread to the locals — brings in gold and cheers up the neighbourhood.',
    },
    restaurant: {
      name: 'Restaurant',
      desc: 'A fine eatery: serious gold from bread and cloth. Needs a level 2 Town Hall.',
    },
    tower: { name: 'Watchtower', desc: 'Shoots approaching enemies on its own.' },
  },

  units: {
    hero: {
      name: 'Hero',
      desc: 'The founder of your kingdom. Gathers anywhere, builds and fights. Respawns at the Town Hall if he falls.',
    },
    citizen: {
      name: 'Citizen',
      desc: 'Works in production buildings. Never fights, but gains experience with every load gathered.',
    },
    landscaper: {
      name: 'Landscaper',
      desc: 'Plants and clears trees and stone. Neither fights nor gathers, but you command them directly.',
    },
    soldier: {
      name: 'Soldier',
      desc: 'Collects tax from houses and defends the town. Gathers nothing. Costs only food.',
    },
    archer: {
      name: 'Archer',
      desc: 'Hits from a distance. Collects tax too. Needs a level 2 Town Hall.',
    },
    knight: {
      name: 'Knight',
      desc: 'A fast, heavily armoured charge. Needs a level 3 Town Hall.',
    },
  },

  crops: {
    wheat: {
      name: 'Wheat',
      desc: 'Ripens in 1 minute, yields 2 wheat and 2 seeds — it multiplies on its own.',
    },
    corn: {
      name: 'Corn',
      desc: 'Ripens in 5 minutes, yields 2 corn and 1 seed. A more valuable material.',
    },
  },

  terraform: {
    plantTree: { name: 'Plant tree', desc: 'Plants a tree on a free tile. Starts as a sapling and grows.' },
    removeTree: { name: 'Fell tree', desc: 'Removes a tree for good — the tile clears and nothing grows back.' },
    placeStone: { name: 'Place stone', desc: 'Sets down a rock: stone for the Quarry, and a roadblock too.' },
    removeStone: { name: 'Clear stone', desc: 'Removes the rock and frees the tile.' },
    buildPath: { name: 'Build path', desc: 'A paved road: anyone walking on it moves much faster.' },
    removePath: { name: 'Remove path', desc: 'Takes up the paving.' },
    buildFence: { name: 'Build fence', desc: 'A palisade blocking one tile. Enemies can break it down.' },
    removeFence: { name: 'Remove fence', desc: 'Takes down the fence.' },
  },

  recipes: {
    smelter: ['Metal', 'Sell ingots'],
    bakery: ['Bread', 'Milling', 'Corn porridge'],
    loom: ['Cloth', 'Sell clothes'],
    bistro: ['Lunch', 'Dinner'],
    restaurant: ['Set menu', 'Feast'],
  },

  needs: [
    { label: 'Food', wish: 'Keep food in the storehouse' },
    { label: 'Work', wish: 'Wants a job — build a workplace or make room' },
    { label: 'Comfortable home', wish: 'Upgrade the House to at least level 2' },
    { label: 'Safety', wish: 'A soldier or watchtower should be near the house' },
    { label: 'Paving', wish: 'Run a path up to the house (Landscaping)' },
    { label: 'Provisions', wish: 'A Bistro or Restaurant nearby, and cloth in store' },
  ],

  moods: ['Happy', 'Content', 'So-so', 'Unhappy', 'Furious'],

  resources: {
    food: 'Food', wood: 'Wood', gold: 'Gold', stone: 'Stone', ore: 'Ore',
    metal: 'Metal', bread: 'Bread', cloth: 'Cloth',
    wheat: 'Wheat', corn: 'Corn', wheatSeed: 'Wheat seed', cornSeed: 'Corn seed',
  },

  players: ['Blue village', 'Red village', 'Green village', 'Yellow village', 'Purple village'],
};

const PACKS = { en: EN };

export function applyContent(lang) {
  capture();
  const pack = PACKS[lang];

  // vissza a magyarra
  if (!pack) {
    for (const k in BUILDINGS) {
      BUILDINGS[k].name = original.buildings[k].name;
      BUILDINGS[k].desc = original.buildings[k].desc;
      if (BUILDINGS[k].recipes && original.recipes[k]) {
        BUILDINGS[k].recipes.forEach((r, i) => { r.name = original.recipes[k][i]; });
      }
    }
    for (const k in UNITS) { UNITS[k].name = original.units[k].name; UNITS[k].desc = original.units[k].desc; }
    for (const k in CROPS) { CROPS[k].name = original.crops[k].name; CROPS[k].desc = original.crops[k].desc; }
    for (const k in TERRAFORM) {
      TERRAFORM[k].name = original.terraform[k].name;
      TERRAFORM[k].desc = original.terraform[k].desc;
    }
    NEEDS.forEach((n, i) => { n.label = original.needs[i].label; n.wish = original.needs[i].wish; });
    MOODS.forEach((m, i) => { m.label = original.moods[i]; });
    Object.assign(RESOURCE_LABEL, original.resources);
    PLAYERS.forEach((p, i) => { p.name = original.players[i]; });
    return;
  }

  for (const k in BUILDINGS) {
    const e = pack.buildings[k];
    if (!e) continue;
    BUILDINGS[k].name = e.name;
    BUILDINGS[k].desc = e.desc;
  }
  for (const k in pack.recipes) {
    const b = BUILDINGS[k];
    if (b && b.recipes) b.recipes.forEach((r, i) => { if (pack.recipes[k][i]) r.name = pack.recipes[k][i]; });
  }
  for (const k in UNITS) {
    const e = pack.units[k];
    if (e) { UNITS[k].name = e.name; UNITS[k].desc = e.desc; }
  }
  for (const k in CROPS) {
    const e = pack.crops[k];
    if (e) { CROPS[k].name = e.name; CROPS[k].desc = e.desc; }
  }
  for (const k in TERRAFORM) {
    const e = pack.terraform[k];
    if (e) { TERRAFORM[k].name = e.name; TERRAFORM[k].desc = e.desc; }
  }
  NEEDS.forEach((n, i) => {
    const e = pack.needs[i];
    if (e) { n.label = e.label; n.wish = e.wish; }
  });
  MOODS.forEach((m, i) => { if (pack.moods[i]) m.label = pack.moods[i]; });
  Object.assign(RESOURCE_LABEL, pack.resources);
  PLAYERS.forEach((p, i) => { if (pack.players[i]) p.name = pack.players[i]; });
}
