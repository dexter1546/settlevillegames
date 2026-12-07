// A vilag allapotanak lementese es visszatoltese.
//
// Ket dologra hasznaljuk:
//  * latogatas: egy masik menetben futo falu allapotat toltjuk le, es
//    csak megnezzuk (semmit nem lehet benne csinalni),
//  * halozati menet: a gazda kliens ezt kuldi a tobbieknek.
//
// A palya terepe kulon utazik, mert a tereprendezes megvaltoztathatja.

import { CHUNK } from './world.js';

const SNAPSHOT_VERSION = 1;

function b64encode(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64decode(str) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'base64'));
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- mentes

// `region` = { x0, y0, x1, y1 } — latogataskor eleg a falu kornyeke, igy a
// pillanatkep tizede akkora.
// `nodes: false` -> a lelohelyeket kihagyjuk (ritkan valtoznak, igy a
// masodpercenkenti frissites tizede akkora).
export function snapshot(g, { terrain = true, region = null, nodes = true } = {}) {
  const inR = (x, y) => !region
    || (x >= region.x0 && x <= region.x1 && y >= region.y0 && y <= region.y1);
  const snap = {
    region,
    v: SNAPSHOT_VERSION,
    seed: g.seed,
    size: g.size,
    time: g.time,
    status: g.status,
    playerCount: g.playerCount,
    starts: g.starts.map((s) => ({ x: s.x, y: s.y })),
    players: g.players.map((p) => ({
      id: p.id, name: p.name,
      res: { ...p.res },
      level: p.level, xp: p.xp,
      citizens: p.citizens, citizenCap: p.citizenCap,
      soldiers: p.soldiers, soldierCap: p.soldierCap,
      taxCollected: p.taxCollected, defeated: p.defeated,
      st: p.settled ? 1 : 0,   // lakik-e valaki ezen a telken
      heroId: p.heroId,
    })),
    nodes: nodes ? g.nodes.filter((n) => inR(n.tx, n.ty)).map((n) => [n.id, n.type, n.tx, n.ty, Math.round(n.amount)]) : null,
    buildings: g.buildings.filter((b) => inR(b.tx, b.ty)).map((b) => ({
      i: b.id, t: b.type, p: b.player, x: b.tx, y: b.ty,
      lv: b.level, ok: b.built ? 1 : 0, pr: round2(b.progress), hp: Math.round(b.hp),
      w: b.workers.length, dw: b.desiredWorkers,
      cr: b.crop || null, gr: round2(b.growth), pa: b.plantedAt || 0,
      tax: Math.round(b.tax), job: b.job || null, r: b.rot || 0,
      rm: b.remote ? 1 : 0,    // szomszed faluja: nalunk csak kep
      q: (b.craftQueue || []).map((c) => [c.key, round2(c.progress || 0)]),
      sl: b.slots,
    })),
    units: g.units.filter((u) => inR(u.x, u.y)).map((u) => ({
      i: u.id, t: u.type, p: u.player,
      x: round2(u.x), y: round2(u.y), f: round2(u.facing),
      lv: u.level, hp: Math.round(u.hp),
      k: u.task.type, in: u.inside ? 1 : 0,
      c: u.carry.amount > 0 ? [u.carry.res, Math.round(u.carry.amount)] : null,
      h: u.home || 0,      // melyik hazban lakik
      j: u.job || 0,       // hol dolgozik
      jp: u.jobPref || null,   // amit a jatekos valasztott neki
      rm: u.remote ? 1 : 0,
      xp: Math.round(u.xp || 0),
    })),
  };
  if (terrain) snap.terrain = encodeTerrain(g, region);
  return snap;
}

function round2(n) { return Math.round((n || 0) * 100) / 100; }

function encodeTerrain(g, region) {
  const x0 = region ? Math.max(0, region.x0) : 0;
  const y0 = region ? Math.max(0, region.y0) : 0;
  const x1 = region ? Math.min(g.size - 1, region.x1) : g.size - 1;
  const y1 = region ? Math.min(g.size - 1, region.y1) : g.size - 1;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const out = new Uint8Array(w * h);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = g.chunkAt(x, y);
      out[(y - y0) * w + (x - x0)] = c.terrain[g.localIdx(x, y)];
    }
  }
  return { x0, y0, w, h, data: b64encode(out) };
}

// ---------------------------------------------------------- visszatoltes

// A latogatashoz eleg egy "nezo" vilag: ugyanazzal a maggal legeneraljuk a
// palyat, majd ravesszuk a kapott allapotot.
export function applySnapshot(g, snap) {
  if (!snap || snap.v !== SNAPSHOT_VERSION) return false;

  g.time = snap.time;
  g.status = snap.status;

  if (snap.terrain) {
    const { x0, y0, w, h, data } = snap.terrain;
    const t = b64decode(data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const gx = x0 + x, gy = y0 + y;
        if (gx >= g.size || gy >= g.size) continue;
        const c = g.chunkAt(gx, gy);
        c.terrain[g.localIdx(gx, gy)] = t[y * w + x];
      }
    }
    g.occVersion++;
  }

  for (const p of snap.players) {
    const mine = g.players[p.id];
    if (!mine) continue;
    Object.assign(mine, {
      res: { ...p.res }, level: p.level, xp: p.xp,
      citizens: p.citizens, citizenCap: p.citizenCap,
      soldiers: p.soldiers, soldierCap: p.soldierCap,
      taxCollected: p.taxCollected, defeated: p.defeated,
      // Regi mentesben meg nincs `st` — olyankor a varoshazabol latszik,
      // hogy lakott-e a telek. Enelkul az ures slotok "legyozottnek"
      // szamitanak, es egyedul a regioban azonnal "gyoztel" volna.
      settled: p.st != null
        ? !!p.st
        : snap.buildings.some((b) => b.p === p.id && b.t === 'townhall'),
      heroId: p.heroId,        // lentebb a friss azonositora igazitjuk
    });
  }

  // Reszleges kep eseten CSAK a lefedett teruletet cserejuk le. Igy a falu
  // kornyeket vissza lehet tolteni ugy, hogy a tobbi erdo a helyen marad.
  const R = snap.region;
  const inR = (x, y) => !R || (x >= R.x0 && x <= R.x1 && y >= R.y0 && y <= R.y1);

  const keepNodes = !snap.nodes;
  const oldNodes = g.nodes.filter((n) => keepNodes || !inR(n.tx, n.ty));
  const oldUnits = g.units.filter((u) => !inR(u.x, u.y));
  const oldBuildings = g.buildings.filter((b) => !inR(b.tx, b.ty));

  g.selection.clear();
  g.units.length = 0;
  g.buildings.length = 0;
  g.nodes.length = 0;
  g.entities.clear();
  g.softOcc.clear();
  for (const ch of g.chunks.values()) ch.occ.fill(0);

  // a kepen kivuli vilag valtozatlanul visszakerul
  for (const n of oldNodes) {
    g.nodes.push(n);
    g.entities.set(n.id, n);
    g.setOcc(n.tx, n.ty, 1, 1, n.id);
  }
  for (const b of oldBuildings) {
    g.buildings.push(b);
    g.entities.set(b.id, b);
    g.setOcc(b.tx, b.ty, b.size, b.size, b.id);
    if (b.def.farmland) g.softOcc.add(b.id);
  }
  for (const u of oldUnits) {
    g.units.push(u);
    g.entities.set(u.id, u);
  }

  if (!keepNodes) {
    for (const [id, type, tx, ty, amount] of snap.nodes) {
      const n = g.createNode(type, tx, ty, amount);
      if (n) n.snapId = id;
    }
  }
  // regi azonosito -> uj epulet, hogy a lakohely es a munkahely visszataljon
  const byOldId = new Map();
  const unitByOldId = new Map();

  for (const b of snap.buildings) {
    const e = g.createBuilding(b.t, b.p, b.x, b.y, !!b.ok);
    if (!e) continue;
    e.snapId = b.i;
    byOldId.set(b.i, e);
    e.level = b.lv;
    e.built = !!b.ok;
    e.progress = b.pr;
    e.hp = b.hp;
    e.desiredWorkers = b.dw;
    e.crop = b.cr;
    e.growth = b.gr;
    e.plantedAt = b.pa || 0;      // a vetes valos ideje — ebbol szamol az eres
    e.tax = b.tax;
    e.job = b.job;
    e.rot = b.r || 0;
    e.remote = !!b.rm;
    e.slots = b.sl;
    e.craftQueue = b.q.map(([key, progress]) => ({ key, progress, paid: true }));
    e.viewWorkers = b.w;
  }
  for (const u of snap.units) {
    const e = g.createUnit(u.t, u.p, u.x, u.y, u.xp || 0);
    if (!e) continue;
    e.snapId = u.i;

    // a lakohely es a munkahely visszaall — enelkul a lakos hajlektalan
    // lenne, a haz uresnek hinne magat, es szulne meg egyet
    if (u.jp) e.jobPref = u.jp;
    const home = u.h ? byOldId.get(u.h) : null;
    if (home) e.home = home.id;
    const job = u.j ? byOldId.get(u.j) : null;
    if (job) {
      e.job = job.id;
      if (!job.workers.includes(e.id)) job.workers.push(e.id);
    }
    e.facing = u.f;
    e.level = u.lv;
    e.hp = u.hp;
    e.inside = !!u.in;
    e.remote = !!u.rm;
    e.task = { type: u.k };
    if (u.c) e.carry = { res: u.c[0], amount: u.c[1] };
    unitByOldId.set(u.i, e);
  }

  // A visszatoltes minden egysegnek UJ azonositot ad, a heroId viszont a
  // regire mutatott. Igy `heroOf()` semmit nem talalt: nem volt kijeloles,
  // nem lehetett iranyitani a hosodet, es ujjaszuletni sem tudott.
  for (const pl of g.players) {
    const found = pl.heroId ? unitByOldId.get(pl.heroId) : null;
    if (found) { pl.heroId = found.id; continue; }
    const any = g.units.find((u) => u.player === pl.id && u.type === 'hero');
    pl.heroId = any ? any.id : null;
  }

  // A REGI mentesekben minden telekre jutott egy hos, akkor is, ha ott soha
  // nem allt falu. A vilag mar nem szuli oket, de a mentesbol visszajonnenek:
  // ezert takaritunk. Egy valodi szomszednak mindig van legalabb egy epulete,
  // szoval akinek egy sincs, az biztosan maradek.
  const ghosts = new Set();
  for (const pl of g.players) {
    if (pl.id === g.humanPlayer) continue;
    if (g.buildings.some((b) => b.player === pl.id)) continue;
    if (!g.units.some((u) => u.player === pl.id)) continue;
    ghosts.add(pl.id);
    pl.heroId = null;
    pl.settled = false;
  }
  if (ghosts.size) {
    for (let i = g.units.length - 1; i >= 0; i--) {
      const u = g.units[i];
      if (!ghosts.has(u.player)) continue;
      g.entities.delete(u.id);
      g.units.splice(i, 1);
    }
  }

  g.recomputeCaps();
  return true;
}

export { SNAPSHOT_VERSION, CHUNK };
