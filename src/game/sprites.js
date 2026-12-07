// Kepek (sprite-ok) betoltese az epuletekhez.
//
// Ha letezik a `public/assets/buildings/<tipus>.png`, a renderer azt rajzolja
// a rajzolt doboz helyett. Szintenkent is lehet kulon kep: `house_2.png`,
// `house_3.png`. Ami nincs meg, arra automatikusan a rajzolt valtozat marad,
// igy barmikor cserelhetsz egyetlen epuletet is.

// Gyakori maskepp elnevezett fajlok — hogy a sajat elnevezesed is mukodjon,
// ne kelljen atnevezni a kepeidet.
const ALIAS = {
  townhall: ['townhall', 'vh', 'varoshaza', 'varoshaz'],
  storehouse: ['storehouse', 'storage', 'raktar'],
  house: ['house', 'haz'],
  lumberjack: ['lumberjack', 'fakitermelo', 'tree', 'fa'],
  quarry: ['quarry', 'kobanya', 'stone', 'ko'],
  hunter: ['hunter', 'vadaszhaz', 'huntinghouse', 'hunterhouse', 'hunterslodge'],
  field: ['field', 'szantofold'],
  goldmine: ['goldmine', 'aranybanya'],
  mine: ['mine', 'banya'],
  smelter: ['smelter', 'koho'],
  bakery: ['bakery', 'pekseg'],
  loom: ['loom', 'takacs'],
  bistro: ['bistro', 'bisztro'],
  restaurant: ['restaurant', 'etterem'],
  tower: ['tower', 'ortorony'],
  fence: ['fence', 'kerites'],
};

const cache = new Map();

function load(key, folder = 'buildings') {
  let entry = cache.get(key);
  if (entry) return entry;
  entry = { img: null, ready: false, failed: false };
  cache.set(key, entry);

  if (typeof Image === 'undefined') { entry.failed = true; return entry; } // node alatt nincs kep
  const img = new Image();
  img.onload = () => { entry.ready = true; entry.img = img; };
  img.onerror = () => { entry.failed = true; };
  const base = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
  const sub = folder ? folder + '/' : '';
  img.src = `${base}assets/${sub}${key.split('/').pop()}.png`;
  return entry;
}

// Az elso letezo kep a felsorolasbol
function firstReady(names, folder) {
  for (const n of names) {
    const e = load(folder + '/' + n, folder);
    if (e.ready) return e.img;
  }
  return null;
}

// Betoltott kep vagy null. A szintes valtozat elsobbseget elvez.
export function buildingSprite(type, level = 1) {
  const names = ALIAS[type] || [type];
  if (level > 1) {
    const lv = firstReady(names.map((n) => `${n}_${level}`), 'buildings');
    if (lv) return lv;
  }
  return firstReady(names, 'buildings');
}

// Lelohelyek (fa, szikla, bogyo, vad, arany, erc) kepe.
// Eloszor az `assets/nodes/` mappaban, aztan az `assets/` gyokereben nezunk.
// Az `assets/buildings/`-ot SZANDEKOSAN kihagyjuk: az ott levo `tree.png` egy
// EPULET (a Fakitermelo) kepe, nem az erdo faie.
export function nodeSprite(type) {
  return firstReady([type], 'nodes') || firstReady([type], '');
}

export function spriteStatus() {
  const out = {};
  for (const [k, v] of cache) out[k] = v.ready ? 'ok' : v.failed ? 'nincs' : 'töltődik';
  return out;
}
