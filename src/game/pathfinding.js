// A* utkereses vegtelen racson, binaris kupaccal + utvonal-simitassal.
// A mezoket szam-kulccsal azonositjuk, igy nincs szukseg palyahatarra.

const OFF = 50000;
const MUL = 100000;
export function tileKey(x, y) { return (x + OFF) * MUL + (y + OFF); }

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(node) {
    const a = this.a;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
];

// nav: { passable(x, y) -> bool }
export function findPath(nav, sx, sy, gx, gy, { maxNodes = 4500, fromX, fromY } = {}) {
  sx |= 0; sy |= 0; gx |= 0; gy |= 0;

  if (!nav.passable(gx, gy)) {
    const alt = nearestPassable(nav, gx, gy, 8);
    if (!alt) return null;
    gx = alt.x; gy = alt.y;
  }
  if (sx === gx && sy === gy) return [];

  const startKey = tileKey(sx, sy);
  const goalKey = tileKey(gx, gy);

  const gScore = new Map();
  const cameFrom = new Map();
  const coords = new Map();
  const closed = new Set();
  const open = new MinHeap();

  gScore.set(startKey, 0);
  coords.set(startKey, [sx, sy]);
  open.push({ k: startKey, x: sx, y: sy, f: heuristic(sx, sy, gx, gy) });

  let expanded = 0;
  let bestKey = startKey;
  let bestH = heuristic(sx, sy, gx, gy);

  while (open.size) {
    const cur = open.pop();
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);

    if (cur.k === goalKey) {
      return smooth(nav, reconstruct(cameFrom, coords, goalKey), fromX ?? sx + 0.5, fromY ?? sy + 0.5);
    }
    if (++expanded > maxNodes) break;

    const cg = gScore.get(cur.k);
    for (const [dx, dy, cost] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!nav.passable(nx, ny)) continue;
      if (dx && dy && (!nav.passable(cur.x + dx, cur.y) || !nav.passable(cur.x, cur.y + dy))) continue;
      const nk = tileKey(nx, ny);
      if (closed.has(nk)) continue;
      const ng = cg + cost;
      const old = gScore.get(nk);
      if (old !== undefined && old <= ng) continue;
      gScore.set(nk, ng);
      cameFrom.set(nk, cur.k);
      coords.set(nk, [nx, ny]);
      const h = heuristic(nx, ny, gx, gy);
      if (h < bestH) { bestH = h; bestKey = nk; }
      open.push({ k: nk, x: nx, y: ny, f: ng + h * 1.05 });
    }
  }

  // Nem ertuk el a celt: menjunk a legkozelebbi megtalalt pontig.
  if (bestKey !== startKey) {
    return smooth(nav, reconstruct(cameFrom, coords, bestKey), fromX ?? sx + 0.5, fromY ?? sy + 0.5);
  }
  return null;
}

function reconstruct(cameFrom, coords, endKey) {
  const path = [];
  let cur = endKey;
  while (cur !== undefined) {
    const c = coords.get(cur);
    if (!c) break;
    path.push({ x: c[0] + 0.5, y: c[1] + 0.5 });
    cur = cameFrom.get(cur);
  }
  path.pop(); // a kiindulo mezo nem kell
  return path.reverse();
}

// Felesleges toresponotok kihagyasa, ha van egyenes ralatas.
// A kiindulopont az egyseg VALODI helye, nem a mezo kozepe.
function smooth(nav, path, sx, sy) {
  if (!path || path.length < 2) return path;
  const out = [];
  let cx = sx, cy = sy;
  let i = 0;
  while (i < path.length) {
    let j = path.length - 1;
    while (j > i && !lineClear(nav, cx, cy, path[j].x, path[j].y)) j--;
    out.push(path[j]);
    cx = path[j].x; cy = path[j].y;
    i = j + 1;
  }
  return out;
}

export function lineClear(nav, x0, y0, x1, y1) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 6);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const x = Math.floor(x0 + (x1 - x0) * t);
    const y = Math.floor(y0 + (y1 - y0) * t);
    if (!nav.passable(x, y)) return false;
  }
  return true;
}

export function nearestPassable(nav, x, y, maxR = 8) {
  x |= 0; y |= 0;
  if (nav.passable(x, y)) return { x, y };
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (nav.passable(x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
    }
  }
  return null;
}

function heuristic(x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  return (dx + dy) + (1.4142 - 2) * Math.min(dx, dy);
}
