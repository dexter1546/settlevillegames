import { TERRAIN, NODE_TYPES } from './constants.js';
import { mulberry32 } from './rng.js';

// Vegtelen, chunk-alapu vilag. A terep tisztan a seedbol szamolodik, igy
// barmelyik pontja kiszamithato tarolas nelkul; a chunkokat csak akkor
// keszitjuk el, amikor valaki odaer vagy odanez.

export const CHUNK = 16;            // egy chunk merete mezoben
export const CHUNK_TILES = CHUNK * CHUNK;

export function chunkCoord(v) { return Math.floor(v / CHUNK); }
export function chunkKey(cx, cy) { return cx * 100000 + cy; }

// ------------------------------------------------------------------ zaj

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) { return t * t * (3 - 2 * t); }

function valueNoise(x, y, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smooth(x - x0), fy = smooth(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

export function fbm(x, y, seed, octaves = 4, scale = 24) {
  let amp = 1, sum = 0, total = 0, f = 1 / scale;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * f, y * f, seed + o * 7919) * amp;
    total += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / total;
}

// -------------------------------------------------------------- generalas

export function terrainAtRaw(x, y, seed) {
  const e = fbm(x, y, seed, 4, 30);
  if (e < 0.300) return TERRAIN.WATER;
  if (e < 0.338) return TERRAIN.SAND;
  if (e > 0.735) return TERRAIN.DIRT;
  return TERRAIN.GRASS;
}

// A megadott pont kornyeken keres jo telepuleshelyet: legyen szarazfold,
// es a kozvetlen kornyek is legyen jarhato.
export function findGoodStart(seed, cx, cy, maxR = 24, bounds = null) {
  let best = { x: cx, y: cy, score: -Infinity };
  for (let r = 0; r <= maxR; r += 2) {
    const steps = r === 0 ? 1 : Math.max(8, r * 2);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(a) * r);
      const y = Math.round(cy + Math.sin(a) * r);
      if (bounds && (x < bounds.min || y < bounds.min || x > bounds.max || y > bounds.max)) continue;
      let land = 0, total = 0;
      for (let dy = -10; dy <= 10; dy += 2) {
        for (let dx = -10; dx <= 10; dx += 2) {
          if (dx * dx + dy * dy > 100) continue;
          total++;
          if (terrainAtRaw(x + dx, y + dy, seed) !== TERRAIN.WATER) land++;
        }
      }
      const score = land / total - r * 0.002;
      if (score > best.score) best = { x, y, score };
      if (land === total && r > 0) return { x, y };
    }
    if (best.score >= 0.97) break;
  }
  return { x: best.x, y: best.y };
}

// Egy chunk terepe + a benne levo lelohelyek leirasa.
export function generateChunk(seed, cx, cy) {
  const terrain = new Uint8Array(CHUNK_TILES);
  const x0 = cx * CHUNK, y0 = cy * CHUNK;

  for (let ty = 0; ty < CHUNK; ty++) {
    for (let tx = 0; tx < CHUNK; tx++) {
      terrain[ty * CHUNK + tx] = terrainAtRaw(x0 + tx, y0 + ty, seed);
    }
  }

  const nodes = [];
  const taken = new Set();
  const put = (type, tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= CHUNK || ty >= CHUNK) return false;
    const i = ty * CHUNK + tx;
    if (terrain[i] === TERRAIN.WATER) return false;
    if (taken.has(i)) return false;
    taken.add(i);
    nodes.push({ type, tx: x0 + tx, ty: y0 + ty, amount: NODE_TYPES[type].amount });
    return true;
  };

  // erdok a zajbol
  for (let ty = 0; ty < CHUNK; ty++) {
    for (let tx = 0; tx < CHUNK; tx++) {
      const wx = x0 + tx, wy = y0 + ty;
      if (fbm(wx, wy, seed + 4242, 3, 17) > 0.618 && hash2(wx, wy, seed + 99) < 0.58) {
        put('tree', tx, ty);
      }
    }
  }

  // banyak, bogyosok, vad — chunkonkent determinisztikus esellyel
  const rng = mulberry32((hash2(cx, cy, seed + 31337) * 4294967296) | 0);
  const cluster = (type, count, spread) => {
    const bx = Math.floor(rng() * CHUNK), by = Math.floor(rng() * CHUNK);
    for (let i = 0; i < count; i++) {
      const tx = Math.round(bx + (rng() - 0.5) * spread * 2);
      const ty = Math.round(by + (rng() - 0.5) * spread * 2);
      const idx = nodes.findIndex((n) => n.tx === x0 + tx && n.ty === y0 + ty);
      if (idx >= 0) { nodes.splice(idx, 1); taken.delete(ty * CHUNK + tx); }
      put(type, tx, ty);
    }
  };
  if (rng() < 0.20) cluster('gold', 5, 1.6);
  if (rng() < 0.24) cluster('ore', 6, 1.7);
  if (rng() < 0.22) cluster('stone', 5, 1.6);
  if (rng() < 0.30) cluster('berry', 5, 1.8);
  if (rng() < 0.34) cluster('deer', 4, 2.4);

  return { terrain, nodes };
}
