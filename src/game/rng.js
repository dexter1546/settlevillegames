// Determinisztikus veletlenszam-generator, hogy ugyanaz a seed
// ugyanazt a palyat adja vissza.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// Ertek-zaj (value noise) racs + bilinearis interpolacio, tobb oktavval.
export function fractalNoise(rng, w, h, cells, octaves = 3) {
  const out = new Float32Array(w * h);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const c = Math.max(2, Math.round(cells * Math.pow(2, o)));
    const grid = new Float32Array((c + 1) * (c + 1));
    for (let i = 0; i < grid.length; i++) grid[i] = rng();
    for (let y = 0; y < h; y++) {
      const gy = (y / h) * c;
      const y0 = Math.floor(gy);
      const fy = smooth(gy - y0);
      for (let x = 0; x < w; x++) {
        const gx = (x / w) * c;
        const x0 = Math.floor(gx);
        const fx = smooth(gx - x0);
        const a = grid[y0 * (c + 1) + x0];
        const b = grid[y0 * (c + 1) + x0 + 1];
        const cc = grid[(y0 + 1) * (c + 1) + x0];
        const d = grid[(y0 + 1) * (c + 1) + x0 + 1];
        const top = a + (b - a) * fx;
        const bot = cc + (d - cc) * fx;
        out[y * w + x] += (top + (bot - top) * fy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}
