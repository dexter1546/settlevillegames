import {
  isoX, isoY, MAP_SIZE, TERRAIN, NODE_TYPES, UNITS, BUILDINGS, PLAYERS, MAX_PLAYERS,
  START_RESOURCES, GATHER_REACH, DROPOFF_REACH, BUILD_REACH, TAX_MIN, BASE_STORAGE,
  RESOURCE_KINDS, LEVEL_GAIN, MAX_LEVEL, levelOf, TERRAFORM,
  CRAFT_SLOTS_START, CRAFT_SLOTS_MAX, CROPS,
  VILLAGE_XP, VILLAGE_MAX, VILLAGE_XP_GAIN, fieldCap, nextFieldUnlock,
  PATH_SPEED, FOOD_PER_CITIZEN, STARVE_INTERVAL, TERRITORY, NEEDS, moodOf,
  DAY_LENGTH, NIGHT_DARKNESS, NIGHT_WORK, NIGHT_SIGHT, darknessAt, phaseAt, clockAt,
} from './constants.js';
import { CHUNK, CHUNK_TILES, chunkKey, generateChunk, findGoodStart } from './world.js';
import { findPath, nearestPassable, tileKey } from './pathfinding.js';
import { AIController } from './ai.js';
import { updateRaid } from './raid.js';

let NEXT_ID = 1;

// A palyan kivuli terulet: mindig viz (jarhatatlan), sosem valtozik.
const EMPTY_CHUNK = {
  cx: -1, cy: -1,
  terrain: new Uint8Array(CHUNK_TILES).fill(TERRAIN.WATER),
  occ: new Uint32Array(CHUNK_TILES),
  path: new Uint8Array(CHUNK_TILES),
};
const HASH_CELL = 3; // mezo / terbeli cella

export class Game {
  constructor(opts = {}) {
    const {
      seed = (Math.random() * 1e9) | 0, mapSize = MAP_SIZE,
      difficulty = 'normal', peaceful = true, clock = null,
    } = opts;
    this.seed = seed;
    this.difficulty = difficulty;
    this.peaceful = peaceful; // ha igaz, az ellenfel sosem tamad, csak vedekezik
    // A VALOS ora. A bongeszoben ez a rendszerido; fejetlen teszteknel a hivo
    // adhat sajat orat, kulonben egy masodperc alatt lefuttatott 15 perces
    // szimulacioban semmi nem erne be.
    this.now = clock || (() => Date.now());
    this.size = mapSize;      // a palya merete mezoben (negyzet)

    // A palya indulaskor egyben elkeszul (a chunkok csak a tarolas egysegei).
    this.chunks = new Map();
    this._lastChunk = null;
    this.occVersion = 0;

    this.entities = new Map();
    this.units = [];
    this.buildings = [];
    this.nodes = [];
    this.projectiles = [];
    this.effects = [];
    this.notifications = [];
    this.regrow = [];        // kivagott lelohelyek, amik ujra kihajtanak
    this.regrowTimer = 2;

    this.selection = new Set();
    this.groups = new Map(); // iranyitasi csoportok (1-9), a felulet hasznalja
    this.time = 0;
    this.speed = 1;   // rogzitett: a jatekido nem gyorsithato es nem ugorhato
    this.paused = false;   // a falu elete nem allithato meg, csak a jatek vege allitja le
    this.status = 'playing'; // playing | won | lost
    this.pathBudget = 50;
    this.softOcc = new Set();   // athaladhato epuletek (szantofold) azonositoi
    this.raid = null;           // eppen futo rajtautes a szomszedon
    this.lastRaid = null;       // az utolso rajtautes jelentese
    this.raidCooldownUntil = 0; // eddig nem indithatsz ujat

    // Hany falu lakja ezt a vilagot (1-5). Halozati menetben a szerver adja meg.
    this.playerCount = Math.max(1, Math.min(MAX_PLAYERS, opts.players || 1));
    this.humanPlayer = Math.max(0, Math.min(this.playerCount - 1, opts.humanPlayer ?? 0));   // akit iranyitasz
    // Csak nezelodesi (latogato) mod: semmit nem lehet megvaltoztatni.
    this.readOnly = !!opts.readOnly;
    this.viewPlayer = this.humanPlayer;

    // A REGIO kozos oraja. A nap-ejszaka ciklus ebbol szamol, nem a kliens
    // sajat futasidejebol — igy egy regioban mindenkinel ugyanannyi az ido,
    // fuggetlenul attol, ki mikor lepett be vagy toltott ujra.
    this.regionEpoch = opts.regionEpoch || 0;

    // A telepulesek a palya kozepe kore, egyenletesen szetosztva, szarazfoldon
    const bounds = { min: 10, max: this.size - 11 };
    const mid = (this.size - 1) / 2;
    const ring = this.size * 0.30;
    this.starts = [];
    for (let i = 0; i < this.playerCount; i++) {
      const a = (i / this.playerCount) * Math.PI * 2 - Math.PI * 0.75;
      const gx = Math.round(mid + Math.cos(a) * ring);
      const gy = Math.round(mid + Math.sin(a) * ring);
      this.starts.push(findGoodStart(seed + i * 97, gx, gy, 26, bounds));
    }

    this.players = PLAYERS.slice(0, this.playerCount).map((p, i) => ({
      ...p,
      res: { ...START_RESOURCES },
      citizens: 0, citizenCap: 0,
      soldiers: 0, soldierCap: 0,
      heroId: null, heroRespawnAt: 0, heroXp: 0,
      settled: false,        // lakik-e valaki ezen a telken

      xp: 0, level: 1, levelFlash: 0,     // a telepules osszesitett szintje
      kills: 0, losses: 0,
      gathered: Object.fromEntries(RESOURCE_KINDS.map((k) => [k, 0])),
      taxCollected: 0,
      defeated: false,
      employTimer: Math.random(),
      startTile: this.starts[i],
    }));

    this.nav = { passable: (x, y) => this.isPassable(x, y) };
    this.hash = new Map();

    // az egesz palya legeneralasa elore
    this.ensureArea(0, 0, this.size - 1, this.size - 1);

    // kezdohelyek elokeszitese: tisztas + biztos nyersanyagok
    for (const st of this.starts) this.seedStartArea(st);

    // Csak NEKED szuletik hos. A tobbi telek addig ures, amig valaki oda nem
    // koltozik — a szomszedok hoseit a falujukkal egyutt toltjuk be, tavoli
    // masolatkent. Korabban mind az ot slotra szulettek hosok, es a masik negy
    // ugy allt a palyan, mint egy-egy ellenseg, aki sosem letezett.
    {
      const st = this.starts[this.humanPlayer];
      const spot = this.findFreeSpot(st.x, st.y);
      const hero = this.createUnit('hero', this.humanPlayer, spot.x, spot.y);
      this.players[this.humanPlayer].heroId = hero.id;
      this.players[this.humanPlayer].settled = true;
    }

    // Alapertelmezetten nincs gepi ellenfel — a tobbi falu emberi jatekose.
    this.ai = (opts.ai || []).map((id) => new AIController(this, id, difficulty));
    this.recomputeCaps();
    this.selectDefault();
    this.camera = {
      x: isoX(this.starts[this.humanPlayer].x, this.starts[this.humanPlayer].y) - 420,
      y: isoY(this.starts[this.humanPlayer].x, this.starts[this.humanPlayer].y) - 300,
      zoom: 1,
    };
  }

  // ------------------------------------------------------------- chunkok

  chunk(cx, cy) {
    const key = chunkKey(cx, cy);
    let c = this.chunks.get(key);
    if (c) return c;
    const data = generateChunk(this.seed, cx, cy);
    c = {
      cx, cy,
      terrain: data.terrain,
      occ: new Uint32Array(CHUNK_TILES),
      path: new Uint8Array(CHUNK_TILES), // kikovezett mezok
    };
    this.chunks.set(key, c);
    for (const n of data.nodes) {
      if (this.nearStart(n.tx, n.ty, 5)) continue;   // a telepules helye maradjon szabad
      if (this.occupiedNear(n.tx, n.ty)) continue;   // ne zarjunk korbe senkit
      this.createNode(n.type, n.tx, n.ty, n.amount);
    }
    return c;
  }

  chunkAt(x, y) {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK);
    if (cx < 0 || cy < 0) return EMPTY_CHUNK;
    const l = this._lastChunk;
    if (l && l.cx === cx && l.cy === cy) return l;
    const c = this.chunk(cx, cy);
    this._lastChunk = c;
    return c;
  }

  localIdx(x, y) {
    const lx = ((x % CHUNK) + CHUNK) % CHUNK;
    const ly = ((y % CHUNK) + CHUNK) % CHUNK;
    return ly * CHUNK + lx;
  }

  // Chunkok elokeszitese egy teruleten (a palyan belul)
  ensureArea(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0);
    x1 = Math.min(this.size - 1, x1); y1 = Math.min(this.size - 1, y1);
    if (x1 < x0 || y1 < y0) return;
    const c0x = Math.floor(x0 / CHUNK), c1x = Math.floor(x1 / CHUNK);
    const c0y = Math.floor(y0 / CHUNK), c1y = Math.floor(y1 / CHUNK);
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) this.chunk(cx, cy);
    }
  }

  // Van-e egyseg vagy epulet a mezo kozeleben? Uj chunk generalasakor
  // ilyen helyre nem noveszunk fat, kulonben beszorulnanak.
  occupiedNear(x, y) {
    for (const u of this.units) {
      if (Math.abs(u.x - (x + 0.5)) < 2 && Math.abs(u.y - (y + 0.5)) < 2) return true;
    }
    for (const b of this.buildings) {
      if (x >= b.tx - 2 && x < b.tx + b.size + 2 && y >= b.ty - 2 && y < b.ty + b.size + 2) return true;
    }
    return false;
  }

  nearStart(x, y, r) {
    for (const st of this.starts) {
      if (Math.hypot(st.x - x, st.y - y) < r) return true;
    }
    return false;
  }

  // Minden telepules ugyanolyan indulast kap: tisztas + a negy nyersanyag.
  seedStartArea(st) {
    for (let cy = -2; cy <= 2; cy++) {
      for (let cx = -2; cx <= 2; cx++) {
        this.chunk(Math.floor(st.x / CHUNK) + cx, Math.floor(st.y / CHUNK) + cy);
      }
    }
    for (let y = st.y - 5; y <= st.y + 5; y++) {
      for (let x = st.x - 5; x <= st.x + 5; x++) {
        if (Math.hypot(x - st.x, y - st.y) > 5) continue;
        const c = this.chunkAt(x, y);
        const i = this.localIdx(x, y);
        if (c.terrain[i] === TERRAIN.WATER) c.terrain[i] = TERRAIN.GRASS;
      }
    }
    for (const n of [...this.nodes]) {
      // a telepules helyet veglegesen megtisztitjuk (ide ne nojon vissza fa)
      if (Math.hypot(n.x - st.x, n.y - st.y) < 5) { n.noRegrow = true; this.kill(n); }
    }
    const pack = [
      { type: 'tree', dx: -6, dy: -5, n: 14, spread: 2.6 },
      { type: 'tree', dx: 7, dy: 4, n: 12, spread: 2.4 },
      { type: 'berry', dx: 6, dy: -5, n: 5, spread: 1.5 },
      { type: 'deer', dx: -7, dy: 6, n: 4, spread: 2.0 },
      { type: 'stone', dx: 5, dy: 7, n: 5, spread: 1.4 },
      { type: 'gold', dx: -8, dy: 1, n: 5, spread: 1.4 },
      { type: 'ore', dx: 8, dy: 8, n: 5, spread: 1.5 },
    ];
    let a = (this.seed ^ (st.x * 7919) ^ (st.y * 104729)) >>> 0;
    const rng = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    for (const e of pack) {
      const bx = st.x + e.dx, by = st.y + e.dy;
      let placed = 0;
      for (let tries = 0; tries < e.n * 12 && placed < e.n; tries++) {
        const x = Math.round(bx + (rng() - 0.5) * e.spread * 2);
        const y = Math.round(by + (rng() - 0.5) * e.spread * 2);
        if (this.nearStart(x, y, 5)) continue;
        const c = this.chunkAt(x, y);
        const i = this.localIdx(x, y);
        if (c.terrain[i] === TERRAIN.WATER) c.terrain[i] = TERRAIN.GRASS;
        if (c.occ[i] !== 0) continue;
        this.createNode(e.type, x, y, NODE_TYPES[e.type].amount);
        placed++;
      }
    }
  }

  // ---------------------------------------------------------------- palya

  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.size && y < this.size; }

  terrainAt(x, y) { return this.chunkAt(x, y).terrain[this.localIdx(x, y)]; }

  hasPath(x, y) {
    if (!this.inBounds(x, y)) return false;
    return this.chunkAt(x, y).path[this.localIdx(x, y)] === 1;
  }

  setPath(x, y, on) {
    if (!this.inBounds(x, y)) return;
    this.chunkAt(x, y).path[this.localIdx(x, y)] = on ? 1 : 0;
  }

  isPassable(x, y) {
    if (!this.inBounds(x, y)) return false;
    const c = this.chunkAt(x, y);
    const i = this.localIdx(x, y);
    if (c.terrain[i] === TERRAIN.WATER) return false;
    const o = c.occ[i];
    return o === 0 || this.softOcc.has(o);   // a szantofoldon at lehet menni
  }

  occupantAt(x, y) {
    if (!this.inBounds(x, y)) return null;
    const id = this.chunkAt(x, y).occ[this.localIdx(x, y)];
    return id ? this.entities.get(id) || null : null;
  }

  setOcc(tx, ty, w, h, id) {
    for (let y = ty; y < ty + h; y++) {
      for (let x = tx; x < tx + w; x++) {
        if (!this.inBounds(x, y)) continue;
        this.chunkAt(x, y).occ[this.localIdx(x, y)] = id;
      }
    }
    this.occVersion++; // az elerhetoseg-terkep elavult
  }

  // Honnan indul a telepules? (varoshaza, kulonben a hos)
  originOf(player) {
    const hall = this.buildings.find((b) => b.player === player && b.type === 'townhall');
    if (hall) return { x: Math.floor(hall.x), y: Math.floor(hall.y) };
    const hero = this.heroOf(player);
    if (hero) return { x: Math.floor(hero.x), y: Math.floor(hero.y) };
    const any = this.units.find((u) => u.player === player);
    return any ? { x: Math.floor(any.x), y: Math.floor(any.y) } : null;
  }

  // Elarasztassal bejarjuk, hova lehet eljutni a telepulesrol. Vegtelen
  // palyan korlatozzuk a bejart mezok szamat, es az eredmenyt tarolјuk.
  reachSet(player) {
    const origin = this.originOf(player);
    if (!origin) return null;
    const cache = this._reach;
    if (cache && cache.player === player && cache.version === this.occVersion
        && cache.ox === origin.x && cache.oy === origin.y) return cache.set;

    const start = nearestPassable(this.nav, origin.x, origin.y, 8);
    if (!start) return null;
    const set = new Set();
    const queue = [start.x, start.y];
    set.add(tileKey(start.x, start.y));
    const LIMIT = 30000;
    for (let qi = 0; qi < queue.length && set.size < LIMIT; qi += 2) {
      const x = queue[qi], y = queue[qi + 1];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        const k = tileKey(nx, ny);
        if (set.has(k)) continue;
        if (!this.isPassable(nx, ny)) continue;
        set.add(k);
        queue.push(nx, ny);
      }
    }
    this._reach = { player, version: this.occVersion, ox: origin.x, oy: origin.y, set };
    return set;
  }

  // ------------------------------------------------------------- napszak

  // 0.18-nal kezdunk, hogy a jatek vilagos reggellel induljon
  // Hany masodperce megy a regio? Ha nem tudjuk (egyjatekos teszt, offline),
  // a sajat futasidonk marad.
  worldSeconds() {
    if (!this.regionEpoch) return this.time;
    return Math.max(0, (this.now() - this.regionEpoch) / 1000);
  }

  dayProgress() { return ((this.worldSeconds() / DAY_LENGTH) + 0.18) % 1; }
  dayNumber() { return Math.floor(this.worldSeconds() / DAY_LENGTH + 0.18) + 1; }
  // 0 = nappal, 1 = legsotetebb ejszaka
  nightLevel() { return darknessAt(this.dayProgress()); }
  darkness() { return this.nightLevel() * NIGHT_DARKNESS; }
  dayPhase() { return phaseAt(this.dayProgress()); }

  isNight() { return this.nightLevel() > 0.55; }

  // Ejjel lassabb a munka es rovidebb a latotav
  workFactor() { return 1 - (1 - NIGHT_WORK) * this.nightLevel(); }
  sightOf(u) { return u.def.los * (1 - (1 - NIGHT_SIGHT) * this.nightLevel()); }

  // ---------------------------------------------------------------- szint

  unitSpeed(u) {
    const base = u.def.speed * (1 + LEVEL_GAIN.speed * (u.level - 1));
    return this.hasPath(Math.floor(u.x), Math.floor(u.y)) ? base * PATH_SPEED : base;
  }
  unitAtk(u) { return u.def.atk * (1 + LEVEL_GAIN.atk * (u.level - 1)); }
  unitGather(u) { return (u.def.gatherRate || 0) * (1 + LEVEL_GAIN.rate * (u.level - 1)); }
  unitMaxHp(u) { return u.def.hp * (1 + LEVEL_GAIN.hp * (u.level - 1)); }

  addXp(u, amount) {
    if (!amount || u.level >= MAX_LEVEL) return;
    u.xp += amount;
    const lvl = levelOf(u.xp);
    if (lvl > u.level) {
      const before = u.maxHp;
      u.level = lvl;
      u.maxHp = this.unitMaxHp(u);
      u.hp += u.maxHp - before;
      this.effects.push({ type: 'levelup', x: u.x, y: u.y, t: 0, dur: 1.1, unitId: u.id });
      if (u.player === this.humanPlayer) {
        this.notify(`${this.nameOf(u)} ${lvl}. szintre lépett!`, 'good');
      }
    }
    if (u.type === 'hero') this.players[u.player].heroXp = u.xp;
  }

  // ------------------------------------------------------------ entitasok

  createNode(type, tx, ty, amount) {
    const def = NODE_TYPES[type];
    const e = {
      id: NEXT_ID++, kind: 'node', type, def,
      res: def.res, amount: amount ?? def.amount, maxAmount: def.amount,
      tx, ty, x: tx + 0.5, y: ty + 0.5, radius: def.radius,
      variant: Math.abs((tx * 7919 + ty * 104729)) % 4,
      blockedUntil: 0,
    };
    this.entities.set(e.id, e);
    this.nodes.push(e);
    this.setOcc(tx, ty, 1, 1, e.id);
    return e;
  }

  createUnit(type, player, x, y, xp = 0) {
    const def = UNITS[type];
    const e = {
      id: NEXT_ID++, kind: 'unit', type, def, player,
      x, y, facing: Math.PI / 2,
      xp, level: levelOf(xp),
      hp: 0, maxHp: 0, radius: def.radius,
      task: { type: 'idle' },
      path: null, pathIdx: 0, dest: null, destFor: null,
      carry: { res: null, amount: 0 },
      job: null, home: null,
      cooldown: 0, stuck: 0, scanTimer: Math.random(),
      lastX: x, lastY: y, anim: Math.random() * 10,
      hurtTimer: 0, attackAnim: 0, working: false,
      pathBlockedUntil: 0, gatherAcc: 0,
    };
    e.maxHp = this.unitMaxHp(e);
    e.hp = e.maxHp;
    this.entities.set(e.id, e);
    this.units.push(e);
    this.recomputeCaps();
    return e;
  }

  canPlace(type, tx, ty, ignoreUnits = false, player = null) {
    const def = BUILDINGS[type];
    const s = def.size;
    for (let y = ty; y < ty + s; y++) {
      for (let x = tx; x < tx + s; x++) {
        if (!this.inBounds(x, y)) return false;
        const c = this.chunkAt(x, y);
        const i = this.localIdx(x, y);
        if (c.terrain[i] === TERRAIN.WATER) return false;
        if (c.occ[i] !== 0) return false;
      }
    }
    if (!this.hasAccess(tx, ty, s, player)) return false;
    if (player !== null && def.needsHall) {
      const hall = this.townhallOf(player);
      if (!hall || hall.level < def.needsHall) return false;
    }
    if (player !== null && type !== 'townhall') {
      // az epulet kozeppontjanak a sajat teruleten kell lennie
      if (!this.inTerritory(player, tx + s / 2, ty + s / 2)) return false;
    }
    if (!ignoreUnits) {
      for (const u of this.queryUnits(tx + s / 2, ty + s / 2, s)) {
        if (u.player !== this.humanPlayer &&
            u.x >= tx && u.x < tx + s && u.y >= ty && u.y < ty + s) return false;
      }
    }
    return true;
  }

  // Van-e legalabb egy jarhato mezo az epulet mellett? Enelkul senki
  // nem tudna odamenni epiteni vagy dolgozni.
  hasAccess(tx, ty, size, player = null) {
    const set = player === null ? null : this.reachSet(player);
    const ok = (x, y) => {
      if (!this.isPassable(x, y)) return false;
      return !set || set.has(tileKey(x, y));
    };
    for (let x = tx - 1; x <= tx + size; x++) {
      if (ok(x, ty - 1) || ok(x, ty + size)) return true;
    }
    for (let y = ty; y < ty + size; y++) {
      if (ok(tx - 1, y) || ok(tx + size, y)) return true;
    }
    return false;
  }

  createBuilding(type, player, tx, ty, instant = false, rot = 0) {
    const def = BUILDINGS[type];
    if (!this.canPlace(type, tx, ty, true)) return null;
    if (type === 'townhall' && this.players[player]) this.players[player].settled = true;
    const lv = def.levels[0];
    const e = {
      id: NEXT_ID++, kind: 'building', type, def, player,
      tx, ty, size: def.size,
      x: tx + def.size / 2, y: ty + def.size / 2,
      level: 1,
      maxHp: lv.hp || def.hp,
      hp: 0,
      built: !!instant, progress: instant ? 1 : 0,
      upgrading: null,
      workers: [], desiredWorkers: lv.workers || 0,
      queue: [], rally: null, cooldown: 0,
      tax: 0, citizenTimer: def.citizenTime || 0, taxClaimedBy: null,
      craftQueue: [], slots: def.recipes ? CRAFT_SLOTS_START : 0, craftWarning: null,
      crop: null, growth: 0, plantedAt: 0, harvester: null,   // szantofold: mi no rajta
      rot: 0,                                    // melyik iranyba nez (0-3)
      job: null, // haznal: az itt lakok valasztott foglalkozasa (null = automatikus)
      warning: null, warnTimer: 0, noFood: false,
      radius: def.size / 2,
      hurtTimer: 0, popBlocked: false,
      createdAt: this.time, lastBuilder: this.time, warnedIdle: false,
    };
    e.rot = ((rot % 4) + 4) % 4;
    e.hp = instant ? e.maxHp : Math.max(1, e.maxHp * 0.12);
    this.entities.set(e.id, e);
    this.buildings.push(e);
    this.setOcc(tx, ty, def.size, def.size, e.id);
    if (def.farmland) this.softOcc.add(e.id);
    else this.pushUnitsOut(e);
    if (instant) this.recomputeCaps();
    return e;
  }

  lvl(b) { return b.def.levels[b.level - 1]; }

  pushUnitsOut(b) {
    for (const u of this.units) {
      if (u.x >= b.tx && u.x < b.tx + b.size && u.y >= b.ty && u.y < b.ty + b.size) {
        const spot = this.findFreeSpot(b.x, b.y, Math.ceil(b.size / 2));
        u.x = spot.x; u.y = spot.y;
        u.path = null; u.dest = null; u.destFor = null;
      }
    }
  }

  findFreeSpot(x, y, startR = 1) {
    const cx = Math.floor(x), cy = Math.floor(y);
    for (let r = startR; r < 16; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const nx = cx + dx, ny = cy + dy;
          if (this.isPassable(nx, ny)) return { x: nx + 0.5, y: ny + 0.5 };
        }
      }
    }
    return { x: cx + 0.5, y: cy + 0.5 };
  }

  kill(e) {
    if (e.dead) return;
    e.dead = true;
    this.entities.delete(e.id);
    this.selection.delete(e.id);

    if (e.kind === 'unit') {
      const i = this.units.indexOf(e);
      if (i >= 0) this.units.splice(i, 1);
      this.players[e.player].losses++;
      this.unemploy(e);
      this.effects.push({ type: 'death', x: e.x, y: e.y, t: 0, dur: 0.6, color: this.players[e.player].color });
      if (e.type === 'hero') this.onHeroDeath(e);
      this.recomputeCaps();
    } else if (e.kind === 'building') {
      const i = this.buildings.indexOf(e);
      if (i >= 0) this.buildings.splice(i, 1);
      this.setOcc(e.tx, e.ty, e.size, e.size, 0);
      this.softOcc.delete(e.id);
      this.effects.push({ type: 'rubble', x: e.x, y: e.y, t: 0, dur: 1.4, size: e.size });
      for (const q of e.queue) this.refund(e.player, UNITS[q.type].cost);
      for (const id of e.workers) {
        const u = this.entities.get(id);
        if (u) { u.job = null; this.setTask(u, { type: 'idle' }); }
      }
      for (const u of this.units) {
        if (u.home === e.id) { u.home = null; u.inside = false; }
      }
      if (e.player === this.humanPlayer && e.built) this.notify(`${e.def.name} elpusztult!`, 'bad');
      this.recomputeCaps();
    } else if (e.kind === 'node') {
      const i = this.nodes.indexOf(e);
      if (i >= 0) this.nodes.splice(i, 1);
      this.setOcc(e.tx, e.ty, 1, 1, 0);
      if (e.def.regrow && !e.noRegrow) {
        this.regrow.push({ type: e.type, tx: e.tx, ty: e.ty, at: this.time + e.def.regrow });
      }
    }
  }

  onHeroDeath(hero) {
    const p = this.players[hero.player];
    p.heroId = null;
    p.heroXp = hero.xp;
    const hall = this.townhallOf(hero.player);
    if (hall) {
      p.heroRespawnAt = this.time + hero.def.respawn;
      if (hero.player === this.humanPlayer) {
        this.notify(`A Hős elesett! ${hero.def.respawn} mp múlva visszatér.`, 'bad');
      }
    } else {
      p.heroRespawnAt = 0;
      if (hero.player === this.humanPlayer) this.notify('A Hős elesett, és nincs Városháza!', 'bad');
    }
  }

  // -------------------------------------------------------- nyersanyagok

  // Mennyi fer el nyersanyagonkent? A Varoshaza es a Raktarak adjak.
  storageCap(player) {
    let cap = BASE_STORAGE;
    for (const b of this.buildings) {
      if (b.player !== player || !b.built) continue;
      const lv = this.lvl(b);
      if (lv.storage) cap += lv.storage;
    }
    return cap;
  }

  // Nyersanyag jovairasa a kapacitas figyelembevetelevel. A felesleg elvesz.
  addRes(player, res, amount) {
    if (!(amount > 0)) return 0;
    const p = this.players[player];
    const cap = this.storageCap(player);
    const space = Math.max(0, cap - p.res[res]);
    const added = Math.min(space, amount);
    p.res[res] += added;
    p.gathered[res] += added;
    // A falu minden 10 beszallitott nyersanyag utan kap egy pont tapasztalatot.
    if (added > 0 && res !== 'wheatSeed' && res !== 'cornSeed') {
      p.xpAcc = (p.xpAcc || 0) + added;
      while (p.xpAcc >= 10) { p.xpAcc -= 10; this.addVillageXp(player, 'gather'); }
    }
    if (added < amount && player === this.humanPlayer) {
      if (this.time - (this._fullWarn || -99) > 15) {
        this._fullWarn = this.time;
        this.notify(`Megtelt a raktár (${this.resName(res)})! Építs Raktárt.`, 'warn');
      }
    }
    return added;
  }

  canAfford(player, cost) {
    if (!cost) return true;
    const r = this.players[player].res;
    for (const k in cost) if (r[k] < cost[k]) return false;
    return true;
  }

  pay(player, cost) {
    if (!cost) return;
    const r = this.players[player].res;
    for (const k in cost) r[k] -= cost[k];
  }

  refund(player, cost) {
    if (!cost) return;
    const r = this.players[player].res;
    for (const k in cost) r[k] += cost[k];
  }

  missingResource(player, cost) {
    const r = this.players[player].res;
    for (const k of RESOURCE_KINDS) if (cost[k] && r[k] < cost[k]) return k;
    return null;
  }

  resName(res) {
    return { wood: 'fa', food: 'élelem', gold: 'arany', stone: 'kő' }[res] || 'nyersanyag';
  }

  recomputeCaps() {
    for (const p of this.players) {
      p.citizens = 0; p.citizenCap = 0;
      p.soldiers = 0; p.soldierCap = 0;
    }
    for (const u of this.units) {
      const p = this.players[u.player];
      if (u.type === 'citizen') p.citizens++;
      else if (u.type !== 'hero' && !u.def.civilian) p.soldiers++;
    }
    for (const b of this.buildings) {
      if (!b.built) continue;
      const p = this.players[b.player];
      const lv = this.lvl(b);
      if (b.type === 'house') p.citizenCap += lv.citizens;
      if (b.type === 'townhall') p.soldierCap += lv.soldierCap;
    }
  }

  // ------------------------------------------------------------ keresesek

  rebuildHash() {
    this.hash.clear();
    for (const u of this.units) {
      if (u.inside) continue; // aki a hazban alszik, arra nem lehet rakoccanni
      const k = ((u.y / HASH_CELL) | 0) * 4096 + ((u.x / HASH_CELL) | 0);
      let arr = this.hash.get(k);
      if (!arr) this.hash.set(k, (arr = []));
      arr.push(u);
    }
  }

  queryUnits(x, y, r) {
    const out = [];
    const c0x = Math.floor((x - r) / HASH_CELL), c1x = Math.floor((x + r) / HASH_CELL);
    const c0y = Math.floor((y - r) / HASH_CELL), c1y = Math.floor((y + r) / HASH_CELL);
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const arr = this.hash.get(cy * 4096 + cx);
        if (!arr) continue;
        for (const u of arr) {
          if ((u.x - x) ** 2 + (u.y - y) ** 2 <= r * r) out.push(u);
        }
      }
    }
    return out;
  }

  distTo(u, e) {
    if (e.kind === 'building') {
      const cx = Math.max(e.tx, Math.min(u.x, e.tx + e.size));
      const cy = Math.max(e.ty, Math.min(u.y, e.ty + e.size));
      return Math.hypot(u.x - cx, u.y - cy);
    }
    return Math.max(0, Math.hypot(u.x - e.x, u.y - e.y) - (e.radius || 0));
  }

  findNearestNode(res, x, y, maxDist = 22, exclude = null) {
    let best = null, bestD = maxDist;
    for (const n of this.nodes) {
      if (n.res !== res || n.amount <= 0 || n === exclude) continue;
      if (n.blockedUntil > this.time) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  findWorkNode(b, exclude = null) {
    const w = b.def.work;
    if (!w || w.self) return null;
    return this.findNearestNode(w.res, b.x, b.y, w.radius, exclude);
  }

  // A sajat epuleteid kore huzott hatar: ezen belul epithetsz es rendezhetsz terepet.
  territoryRadius(b) {
    return TERRITORY[b.type] ?? TERRITORY.default;
  }

  inTerritory(player, x, y) {
    for (const b of this.buildings) {
      if (b.player !== player) continue;
      const r = this.territoryRadius(b);
      if ((b.x - x) ** 2 + (b.y - y) ** 2 <= r * r) return true;
    }
    return false;
  }

  // A hatar korvonalahoz: a jatekos epuletei es sugaruk
  territoryCircles(player) {
    return this.buildings
      .filter((b) => b.player === player)
      .map((b) => ({ x: b.x, y: b.y, r: this.territoryRadius(b) }));
  }

  townhallOf(player) {
    return this.buildings.find((b) => b.player === player && b.type === 'townhall' && b.built) || null;
  }

  // A rajtautesben kiutott Varoshaza allva marad, de tobbe nem celpont.
  knockedOut(e) {
    return !!(e && e.kind === 'building' && e.remote && e.type === 'townhall' && e.hp <= 1);
  }

  findEnemyNear(player, x, y, r, includeBuildings = true, avoid = null) {
    let best = null, bestD = r;
    for (const u of this.queryUnits(x, y, r)) {
      if (u.player === player || u.dead) continue;
      if (avoid && u.id === avoid) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bestD) { bestD = d; best = u; }
    }
    if (best) return best;
    if (!includeBuildings) return null;
    for (const b of this.buildings) {
      if (b.player === player || (avoid && b.id === avoid)) continue;
      if (this.knockedOut(b)) continue;
      const d = Math.hypot(b.x - x, b.y - y) - b.radius;
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  buildingsOf(player, type) {
    return this.buildings.filter((b) => b.player === player && (!type || b.type === type));
  }

  unitsOf(player, type) {
    return this.units.filter((u) => u.player === player && (!type || u.type === type));
  }

  heroOf(player) {
    const id = this.players[player].heroId;
    return id ? this.entities.get(id) || null : null;
  }

  // ------------------------------------------------------ munkahely-kezeles

  workerCap(b) { return Math.min(b.desiredWorkers, this.lvl(b).workers || 0); }

  employ(u, b) {
    if (!b || !b.built || !b.def.work || u.type !== 'citizen') return false;
    if (b.warning) return false;   // kimerult korzet — ide nem kuldunk senkit
    if (b.workers.length >= this.workerCap(b)) return false;
    this.unemploy(u);
    u.job = b.id;
    b.workers.push(u.id);
    this.setTask(u, { type: 'work', bid: b.id, nodeId: null });
    return true;
  }

  unemploy(u) {
    if (!u.job) return;
    const b = this.entities.get(u.job);
    if (b) {
      const i = b.workers.indexOf(u.id);
      if (i >= 0) b.workers.splice(i, 1);
    }
    u.job = null;
    // A feladatat is el kell engedni, kulonben egy mar nem letezo munkan
    // ragad, es a beosztas soha nem veszi eszre, hogy szabad.
    if (u.task.type === 'work') this.setTask(u, { type: 'idle' });
  }

  setWorkerTarget(b, n) {
    if (this.readOnly) return false;
    const lv = this.lvl(b);
    b.desiredWorkers = Math.max(0, Math.min(lv.workers || 0, n));
    while (b.workers.length > b.desiredWorkers) {
      const id = b.workers.pop();
      const u = this.entities.get(id);
      if (u) { u.job = null; this.setTask(u, { type: 'idle' }); }
    }
  }

  // Hany masodpercre eleg a meglevo elelem a jelenlegi lakossagnak?
  foodSeconds(playerId) {
    const p = this.players[playerId];
    const eaters = Math.max(1, p.citizens);
    return p.res.food / (eaters * FOOD_PER_CITIZEN);
  }

  // Mennyire kell MOST az, amit ez a munkahely termel? 0 = felesleges.
  //
  // Enelkul a lakos mindig a legkozelebbi munkahelyre ment, es a falu
  // ehen halt, mikozben valaki fat vagott.
  jobNeed(b, playerId) {
    const p = this.players[playerId];
    const res = b.def.work && !b.def.work.self ? b.def.work.res : null;
    if (!res) return 1;                       // uzem: a jatekos vezenyli recepttel

    const cap = this.storageCap(playerId);
    const fill = cap > 0 ? Math.min(1, p.res[res] / cap) : 1;
    let need = 1 - fill;                      // ami fogytan van, az kell jobban

    if (res === 'food') {
      // Az elelem eletkerdes: ha par percnyi van csak, minden mast megelozz.
      const left = this.foodSeconds(playerId);
      if (left < 120) need += 6;
      else if (left < 300) need += 3;
      else if (left < 600) need += 1;
    }
    return need;
  }

  autoEmploy(playerId) {
    const idle = this.units.filter(
      (u) => u.player === playerId && u.type === 'citizen' && !u.job && u.task.type === 'idle'
    );
    if (!idle.length) return;
    const places = this.buildings.filter(
      (b) => b.player === playerId && b.built && b.def.work && !b.warning
        && b.workers.length < this.workerCap(b)
    );
    if (!places.length) return;
    for (const u of idle) {
      const home = u.home ? this.entities.get(u.home) : null;
      let best = null, bestScore = -Infinity;

      // legerosebb a LAKOSRA adott parancs
      if (u.jobPref) {
        for (const b of places) {
          if (b.type !== u.jobPref || b.workers.length >= this.workerCap(b)) continue;
          const score = -Math.hypot(b.x - u.x, b.y - u.y);
          if (score > bestScore) { bestScore = score; best = b; }
        }
      }

      // aztan a haznal beallitott foglalkozas
      if (!best && home && home.job) {
        for (const b of places) {
          if (b.type !== home.job || b.workers.length >= this.workerCap(b)) continue;
          const score = -Math.hypot(b.x - u.x, b.y - u.y);
          if (score > bestScore) { bestScore = score; best = b; }
        }
      }
      if (!best) {
        bestScore = -Infinity;
        for (const b of places) {
          if (b.workers.length >= this.workerCap(b)) continue;
          // eloszor a szukseg dont, a tavolsag csak holtversenynel
          const score = this.jobNeed(b, playerId) * 100 - Math.hypot(b.x - u.x, b.y - u.y);
          if (score > bestScore) { bestScore = score; best = b; }
        }
      }
      if (!best) break;
      this.employ(u, best);
    }
  }

  // Vesznel: ha fogy az elelem es senki nem termeli, atiranyitunk valakit.
  // Igy a falu nem hal ehen amiatt, hogy mindenki mas munkan van.
  rebalanceForFood(playerId) {
    const p = this.players[playerId];
    if (p.citizens === 0) return;
    if (this.foodSeconds(playerId) > 240) return;         // van meg negy percnyi

    const farms = this.buildings.filter(
      (b) => b.player === playerId && b.built && b.def.work && !b.def.work.self
        && b.def.work.res === 'food' && !b.warning && b.workers.length < this.workerCap(b),
    );
    if (!farms.length) return;

    // dolgozik-e mar barki elelmen?
    const onFood = this.units.some((u) => {
      if (u.player !== playerId || u.type !== 'citizen' || !u.job) return false;
      const b = this.entities.get(u.job);
      return b && b.def.work && b.def.work.res === 'food';
    });
    if (onFood) return;

    // A legkozelebbi mas munkan levo lakost kuldjuk at — de eloszor azt,
    // akire NEM adtal kulon parancsot.
    const farm = farms[0];
    let pick = null, bestD = Infinity;
    for (const pass of [0, 1]) {
      for (const u of this.units) {
        if (u.player !== playerId || u.type !== 'citizen' || !u.job) continue;
        if (u.task.type === 'sleep') continue;
        if (pass === 0 && u.jobPref) continue;      // elso korben a szabadon beosztottak
        const d = Math.hypot(u.x - farm.x, u.y - farm.y);
        if (d < bestD) { bestD = d; pick = u; }
      }
      if (pick) break;
    }
    if (!pick) return;
    this.unemploy(pick);
    this.employ(pick, farm);
    if (playerId === this.humanPlayer) {
      this.notify(`Fogy az élelem — egy lakos átment ide: ${farm.def.name}.`, 'warn');
    }
  }

  // ------------------------------------------------------------- parancsok

  setTask(u, task) {
    u.task = task;
    u.path = null;
    u.pathIdx = 0;
    u.dest = null;
    u.destFor = null;
    u.stuck = 0;
    u.working = false;
  }

  moveUnitTo(u, x, y) {
    const gx = Math.floor(x), gy = Math.floor(y);
    const goalOk = this.isPassable(gx, gy);
    u.dest = { x, y };
    if (this.time < (u.pathBlockedUntil || 0) || this.pathBudget <= 0) {
      u.path = null;
      return;
    }
    this.pathBudget--;
    const p = findPath(this.nav, Math.floor(u.x), Math.floor(u.y), gx, gy, { fromX: u.x, fromY: u.y });
    if (p && p.length) {
      u.path = p;
      if (goalOk) u.path[u.path.length - 1] = { x, y };
      u.pathIdx = 0;
      u.dest = u.path[u.path.length - 1];
      u.pathFails = 0;
    } else if (p && goalOk) {
      u.path = [{ x, y }];
      u.pathIdx = 0;
      u.dest = { x, y };
    } else {
      u.path = null;
      u.dest = null;
      u.pathBlockedUntil = this.time + 1.5 + Math.random();
      u.pathFails = (u.pathFails || 0) + 1;
      u.lastGoal = { x, y };
    }
    u.stuck = 0;
  }

  commandMove(ids, x, y, attackMove = false) {
    const list = ids.map((i) => this.entities.get(i)).filter((e) => e && e.kind === 'unit');
    if (!list.length) return;
    const cols = Math.ceil(Math.sqrt(list.length));
    const rows = Math.ceil(list.length / cols);
    const spacing = 0.95;
    list.forEach((u, i) => {
      const cx = (i % cols) - (cols - 1) / 2;
      const cy = Math.floor(i / cols) - (rows - 1) / 2;
      let tx = x + cx * spacing, ty = y + cy * spacing;
      if (!this.isPassable(Math.floor(tx), Math.floor(ty))) {
        const alt = nearestPassable(this.nav, Math.floor(tx), Math.floor(ty), 4);
        if (alt) { tx = alt.x + 0.5; ty = alt.y + 0.5; }
      }
      if (u.type === 'citizen') this.unemploy(u);
      this.cancelTerraform(u);
      this.setTask(u, { type: attackMove ? 'attackMove' : 'move' });
      this.moveUnitTo(u, tx, ty);
    });
  }

  commandBuild(ids, building) {
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || !u.def.buildRate) continue;
      this.setTask(u, { type: 'build', targetId: building.id });
    }
  }

  commandAttack(ids, target) {
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.def.civilian) continue;
      this.setTask(u, { type: 'attack', targetId: target.id });
    }
  }

  // Jobb klikk: a celpont alapjan dontjuk el, mi a teendo
  commandSmart(ids, worldX, worldY, target) {
    if (this.readOnly) return null;
    const list = ids
      .map((i) => this.entities.get(i))
      .filter((e) => e && e.kind === 'unit' && e.player === this.humanPlayer);
    if (!list.length) return null;

    const heroes = list.filter((u) => u.type === 'hero');
    const military = list.filter((u) => u.type !== 'hero' && u.type !== 'citizen');
    const citizens = []; // a lakosok onalloan dolgoznak, kozvetlenul nem iranyithatok

    if (target && target.player !== undefined && target.player !== this.humanPlayer) {
      const fighters = [...military, ...heroes];
      if (fighters.length) this.commandAttack(fighters.map((u) => u.id), target);
      else this.notify('A lakosok nem harcolnak — küldj katonákat!', 'warn');
      if (citizens.length) this.commandMove(citizens.map((u) => u.id), worldX, worldY);
      return 'attack';
    }

    if (target && target.kind === 'building' && target.player === this.humanPlayer) {
      // beert parcella: a kijelolt hos (vagy barmelyik egyseg) learatja
      if (target.def.farmland && target.crop && target.growth >= 1) {
        const pickers = [...heroes, ...military].filter((u) => u.def.buildRate || u.type === 'hero');
        if (pickers.length) {
          const u = pickers[0];
          target.harvester = u.id;
          u.returnJob = u.job || null;
          this.setTask(u, { type: 'harvest', fid: target.id, left: 2 });
          return 'harvest';
        }
      }
      if (!target.built || target.upgrading) {
        const builders = list.filter((u) => u.def.buildRate);
        if (builders.length) { this.commandBuild(builders.map((u) => u.id), target); return 'build'; }
      }
      if (target.def.work && citizens.length) {
        let hired = 0;
        for (const u of citizens) if (this.employ(u, target)) hired++;
        if (hired) this.notify(`${hired} lakos munkába állt: ${target.def.name}.`, 'good');
        else this.notify(`${target.def.name}: nincs több szabad munkahely.`, 'warn');
        if (heroes.length || military.length) {
          this.commandMove([...heroes, ...military].map((u) => u.id), worldX, worldY);
        }
        return 'employ';
      }
    }

    if (target && target.kind === 'node') {
      for (const h of heroes) this.setTask(h, { type: 'gather', targetId: target.id, res: target.res });
      if (citizens.length) {
        const place = this.bestWorkplaceFor(this.humanPlayer, target.res, target.x, target.y);
        if (place) {
          let hired = 0;
          for (const u of citizens) if (this.employ(u, place)) hired++;
          if (hired) this.notify(`${hired} lakos ide állt munkába: ${place.def.name}.`, 'good');
          else this.notify('Nincs szabad munkahely ehhez a nyersanyaghoz.', 'warn');
        } else {
          const need = { wood: 'Fakitermelőt', stone: 'Kőbányát', gold: 'Aranybányát', food: 'Vadászházat' }[target.res];
          this.notify(`Építs ${need} a lelőhely mellé — a lakosok csak épületben dolgoznak.`, 'warn');
        }
      }
      if (military.length) this.commandMove(military.map((u) => u.id), worldX, worldY);
      return 'gather';
    }

    this.commandMove(list.map((u) => u.id), worldX, worldY);
    return 'move';
  }

  nearestWorkplace(player, type, x, y) {
    let best = null, bestD = Infinity;
    for (const b of this.buildings) {
      if (b.player !== player || !b.built || !b.def.work) continue;
      if (type && b.type !== type) continue;
      if (b.warning || b.workers.length >= this.workerCap(b)) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  // A hazra kattintva allitjuk be, milyen munkat vegezzenek az ott lakok.
  // EGY lakos foglalkozasa. A valasztas megmarad (`jobPref`), igy a magatol
  // futo beosztas nem irja felul — a jatekos dontese eros.
  setCitizenJob(unitId, type) {
    if (this.readOnly) return false;
    const u = this.entities.get(unitId);
    if (!u || u.kind !== 'unit' || u.type !== 'citizen') return false;

    if (!type) {
      u.jobPref = null;
      this.unemploy(u);                       // a kovetkezo koron beosztjuk
      if (u.player === this.humanPlayer) {
        this.notify('Ez a lakos újra magától keres munkát.', 'info');
      }
      return true;
    }

    u.jobPref = type;
    const cur = u.job ? this.entities.get(u.job) : null;
    if (cur && cur.type === type) return true;

    let place = this.nearestWorkplace(u.player, type, u.x, u.y);

    // Ha tele van, HELYET CSINALUNK: kikuldunk onnan valakit, akire nem
    // adtal kulon parancsot. A te dontesed erosebb az automatikus beosztasnal.
    if (!place) {
      let full = null, bestD = Infinity;
      for (const b of this.buildings) {
        if (b.player !== u.player || b.type !== type || !b.built) continue;
        const spare = b.workers
          .map((id) => this.entities.get(id))
          .find((w) => w && w.id !== u.id && !w.jobPref);
        if (!spare) continue;
        const d = Math.hypot(b.x - u.x, b.y - u.y);
        if (d < bestD) { bestD = d; full = { b, spare }; }
      }
      if (full) {
        this.unemploy(full.spare);      // a kovetkezo koron ujra beosztjuk
        place = full.b;
      }
    }

    if (!place) {
      if (u.player === this.humanPlayer) {
        this.notify(`Itt minden helyre külön parancsot adtál: ${BUILDINGS[type].name}.`, 'warn');
      }
      return false;
    }
    this.employ(u, place);
    if (u.player === this.humanPlayer) {
      this.notify(`${this.nameOf(u)} új munkája: ${BUILDINGS[type].name}.`, 'good');
    }
    return true;
  }

  setHouseJob(house, type) {
    if (this.readOnly) return false;
    house.job = type || null;
    let moved = 0;
    for (const u of this.units) {
      if (u.home !== house.id || u.type !== 'citizen') continue;
      u.jobPref = null;              // a hazra adott parancs felulirja az egyenit
      if (!type) continue;
      const cur = this.entities.get(u.job);
      if (cur && cur.type === type) continue;
      const place = this.nearestWorkplace(u.player, type, u.x, u.y);
      if (place && this.employ(u, place)) moved++;
    }
    if (house.player === this.humanPlayer) {
      if (!type) this.notify('A ház lakói automatikusan keresnek munkát.', 'info');
      else if (moved) this.notify(`${moved} lakos átállt: ${BUILDINGS[type].name}.`, 'good');
      else this.notify(`Nincs szabad hely itt: ${BUILDINGS[type].name}.`, 'warn');
    }
    return moved;
  }

  bestWorkplaceFor(player, res, x, y) {
    let best = null, bestD = Infinity;
    for (const b of this.buildings) {
      if (b.player !== player || !b.built || !b.def.work) continue;
      if (b.def.work.res !== res || b.warning) continue;
      if (b.workers.length >= this.workerCap(b)) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  placeBuilding(type, tx, ty, builderIds, rot = 0) {
    if (this.readOnly) return null;
    const def = BUILDINGS[type];
    const player = this.humanPlayer;
    if (type !== 'townhall' && !this.townhallOf(player)) {
      this.notify('Előbb a Városházát kell felépítened!', 'warn');
      return null;
    }
    if (def.needsHall) {
      const hall = this.townhallOf(player);
      if (!hall || hall.level < def.needsHall) {
        this.notify(`Ehhez ${def.needsHall}. szintű Városháza kell.`, 'warn');
        return null;
      }
    }
    if (def.farmland) {
      const cap = this.fieldCapOf(player);
      if (this.fieldsOf(player).length >= cap) {
        const nx = nextFieldUnlock(this.players[player].level);
        this.notify(
          nx
            ? `Elfogytak a parcelláid (${cap}). A ${nx.level}. falu-szinten lesz ${nx.slots}.`
            : `Elérted a parcella-korlátot (${cap}).`,
          'warn',
        );
        return null;
      }
    }
    if (def.unique && this.buildingsOf(player, type).length) {
      this.notify(`Csak egy ${def.name} lehet.`, 'warn');
      return null;
    }
    if (type !== 'townhall' && !this.inTerritory(player, tx + def.size / 2, ty + def.size / 2)) {
      this.notify('Ez már a birodalmadon kívül van — építkezz a Városháza közelébe.', 'warn');
      return null;
    }
    if (!this.canPlace(type, tx, ty, false, player)) {
      this.notify('Ide nem lehet építeni — nincs szabad megközelítés.', 'warn');
      return null;
    }
    if (!this.canAfford(player, def.cost)) {
      this.notify('Nincs elég ' + this.resName(this.missingResource(player, def.cost)) + '!', 'warn');
      return null;
    }
    this.pay(player, def.cost);
    const b = this.createBuilding(type, player, tx, ty, false, rot);
    if (!b) { this.refund(player, def.cost); return null; }

    let builders = (builderIds || [])
      .map((i) => this.entities.get(i))
      .filter((u) => u && u.kind === 'unit' && u.def.buildRate);
    if (!builders.length) builders = this.pickBuilders(player, b, 2);
    if (builders.length) this.commandBuild(builders.map((u) => u.id), b);
    else this.notify('Nincs, aki felépítse — küldj oda valakit!', 'warn');
    return b;
  }

  isRealBuilding(b) { return b.type !== 'fence'; }

  pickBuilders(player, b, count = 2) {
    const out = [];
    const hero = this.heroOf(player);
    if (hero) out.push(hero);
    const rank = (u) => Math.hypot(u.x - b.x, u.y - b.y);
    const idle = this.units
      .filter((u) => u.player === player && u.type === 'citizen' && !u.job)
      .sort((a, c) => rank(a) - rank(c));
    for (const u of idle) { if (out.length >= count) break; out.push(u); }
    if (out.length < count) {
      const busy = this.units
        .filter((u) => u.player === player && u.type === 'citizen' && u.job)
        .sort((a, c) => rank(a) - rank(c));
      for (const u of busy) { if (out.length >= count) break; out.push(u); }
    }
    return out;
  }

  startUpgrade(b) {
    if (this.readOnly) return false;
    if (!b.built || b.upgrading) return false;
    const next = b.level + 1;
    if (next > b.def.levels.length) return false;
    const lv = b.def.levels[next - 1];
    if (!this.canAfford(b.player, lv.cost)) {
      if (b.player === this.humanPlayer) {
        this.notify('Nincs elég ' + this.resName(this.missingResource(b.player, lv.cost)) + ' a fejlesztéshez!', 'warn');
      }
      return false;
    }
    this.pay(b.player, lv.cost);
    b.upgrading = { toLevel: next, progress: 0, time: lv.time, cost: lv.cost };
    const builders = this.pickBuilders(b.player, b, 2);
    if (builders.length) this.commandBuild(builders.map((u) => u.id), b);
    if (b.player === this.humanPlayer) this.notify(`${b.def.name} fejlesztése elkezdődött.`, 'info');
    return true;
  }

  cancelUpgrade(b) {
    if (!b.upgrading) return;
    this.refund(b.player, b.upgrading.cost);
    b.upgrading = null;
  }

  train(building, unitType, force = false) {
    if (this.readOnly) return false;
    const def = UNITS[unitType];
    const p = this.players[building.player];
    const lv = this.lvl(building);
    if (!building.built) return false;
    if (!force && (!lv.trains || !lv.trains.includes(unitType))) return false;
    if (building.queue.length >= 8) return false;
    if (!this.canAfford(building.player, def.cost)) {
      if (building.player === this.humanPlayer) {
        this.notify('Nincs elég ' + this.resName(this.missingResource(building.player, def.cost)) + '!', 'warn');
      }
      return false;
    }
    if (!def.civilian && p.soldiers + building.queue.length >= p.soldierCap) {
      if (building.player === this.humanPlayer) {
        this.notify('Betelt a katonai létszám — fejleszd a Városházát!', 'warn');
      }
      return false;
    }
    this.pay(building.player, def.cost);
    building.queue.push({ type: unitType, timeLeft: def.trainTime, total: def.trainTime });
    return true;
  }

  cancelTrain(building, index = building.queue.length - 1) {
    const q = building.queue[index];
    if (!q) return;
    building.queue.splice(index, 1);
    this.refund(building.player, UNITS[q.type].cost);
  }

  // A kijeloles sosem marad ures: alapbol a Hos van kivalasztva.
  selectDefault() {
    this.selection.clear();
    const hero = this.heroOf(this.humanPlayer);
    if (hero) this.selection.add(hero.id);
  }

  // Sosem maradunk kijeloles nelkul. Kiszedjuk a mar nem letezo egysegeket
  // (meghalt lakos, lebontott epulet, masik regiobol maradt id), es ha igy
  // ures lett, a Hos jon vissza.
  ensureSelection() {
    for (const id of this.selection) {
      const e = this.entities.get(id);
      // csak a mar nem letezot dobjuk: a szomszed epuletet portya kozben
      // szandekosan meg lehet nezni, azt nem szedjuk ki a kezed alol
      if (!e || e.dead) this.selection.delete(id);
    }
    if (this.selection.size === 0) this.selectDefault();
  }

  // --------------------------------------------------------- terepmunka

  // Elvegezheto-e a munka ezen a mezon? (indoklassal, hogy a felulet is tudja)
  terraformCheck(player, action, tx, ty) {
    const def = TERRAFORM[action];
    if (!def) return { ok: false, why: 'Ismeretlen munka.' };
    if (!this.inBounds(tx, ty)) return { ok: false, why: 'Pályán kívül.' };
    const c = this.chunkAt(tx, ty);
    const i = this.localIdx(tx, ty);
    const occupant = c.occ[i] ? this.entities.get(c.occ[i]) : null;

    if (def.place) {
      if (c.terrain[i] === TERRAIN.WATER) return { ok: false, why: 'Vízre nem lehet.' };
      if (def.kind === 'path') {
        if (c.path[i]) return { ok: false, why: 'Már van itt járda.' };
        if (occupant && occupant.kind !== 'unit') return { ok: false, why: 'Foglalt mező.' };
      } else {
        if (occupant) return { ok: false, why: 'Foglalt mező.' };
        for (const u of this.queryUnits(tx + 0.5, ty + 0.5, 1)) {
          if (Math.abs(u.x - (tx + 0.5)) < 0.85 && Math.abs(u.y - (ty + 0.5)) < 0.85) {
            return { ok: false, why: 'Áll ott valaki.', busy: true, blocker: u };
          }
        }
      }
      if (def.kind === 'node') {
        for (const b of this.buildings) {
          if (b.player !== player || b.type === 'fence') continue;
          if (tx >= b.tx - 1 && tx < b.tx + b.size + 1 && ty >= b.ty - 1 && ty < b.ty + b.size + 1) {
            return { ok: false, why: 'Túl közel az épülethez.' };
          }
        }
      }
      if (!this.inTerritory(player, tx + 0.5, ty + 0.5)) {
        return { ok: false, why: 'A birodalmadon kívül.' };
      }
      if (!this.canAfford(player, def.cost)) {
        return { ok: false, why: 'Nincs elég ' + this.resName(this.missingResource(player, def.cost)) + '.' };
      }
      return { ok: true };
    }

    // bontas
    if (def.kind === 'path') {
      if (!c.path[i]) return { ok: false, why: 'Nincs itt járda.' };
      return { ok: true };
    }
    if (def.kind === 'fence') {
      if (!occupant || occupant.kind !== 'building' || occupant.type !== 'fence') {
        return { ok: false, why: 'Nincs itt kerítés.' };
      }
      if (occupant.player !== player) return { ok: false, why: 'Nem a te kerítésed.' };
      return { ok: true };
    }
    if (!occupant || occupant.kind !== 'node' || occupant.type !== def.node) {
      return { ok: false, why: def.node === 'tree' ? 'Nincs itt fa.' : 'Nincs itt kőszikla.' };
    }
    return { ok: true };
  }

  commandTerraform(ids, action, tx, ty) {
    if (this.readOnly) return false;
    const def = TERRAFORM[action];
    // Nincs kulon Tereprendezo: barmelyik embered elvegzi. Eloszor a
    // kijelolteket nezzuk, aztan a raerooket, vegul barkit.
    const canDo = (u) => u && u.kind === 'unit' && u.player === this.humanPlayer
      && !u.dead && !u.inside
      && (u.type === 'citizen' || u.type === 'hero' || u.def.terraformer);

    let workers = (ids || []).map((i) => this.entities.get(i)).filter(canDo);
    if (!workers.length) {
      const all = this.units.filter(canDo);
      const free = all.filter((u) => u.task.type === 'idle');
      const noJob = all.filter((u) => !u.job && u.task.type !== 'sleep');
      workers = free.length ? free : (noJob.length ? noJob : all);
    }
    if (!workers.length) {
      this.notify('Nincs, aki elvégezze — kell egy lakos vagy a Hős.', 'warn');
      return false;
    }

    const check = this.terraformCheck(this.humanPlayer, action, tx, ty);
    if (!check.ok) { this.notify(check.why, 'warn'); return false; }

    // az arat elore levonjuk, megszakitaskor visszajar
    this.pay(this.humanPlayer, def.cost);
    const u = workers.reduce((a, b) =>
      Math.hypot(a.x - tx, a.y - ty) <= Math.hypot(b.x - tx, b.y - ty) ? a : b);
    this.cancelTerraform(u); // ha eppen mas munkan volt, azt visszateritjuk
    u.returnJob = u.job || null;   // a munka utan visszamegy a helyere
    this.setTask(u, { type: 'terraform', action, tx, ty, left: def.time });
    return true;
  }

  cancelTerraform(u) {
    if (u.task.type !== 'terraform') return;
    this.refund(u.player, TERRAFORM[u.task.action].cost);
  }

  // Melyik szomszedos mezorol vegezheto el a munka? Lerakasnal magara a
  // celmezore nem allhat ra, kulonben o maga akadalyozna a munkat.
  workSpotNear(u, tx, ty, excludeSelf) {
    let best = null, bestD = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (excludeSelf && dx === 0 && dy === 0) continue;
        const x = tx + dx, y = ty + dy;
        if (!this.isPassable(x, y)) continue;
        const d = (x + 0.5 - u.x) ** 2 + (y + 0.5 - u.y) ** 2;
        if (d < bestD) { bestD = d; best = { x: x + 0.5, y: y + 0.5 }; }
      }
    }
    return best;
  }

  taskTerraform(u, dt) {
    const t = u.task;
    const def = TERRAFORM[t.action];
    const target = { kind: 'node', x: t.tx + 0.5, y: t.ty + 0.5, radius: 0.4 };
    const reach = u.radius + BUILD_REACH;
    const onTarget = Math.floor(u.x) === t.tx && Math.floor(u.y) === t.ty;

    if (this.distTo(u, target) > reach || (def.place && def.kind !== 'path' && onTarget)) {
      if (u.destFor !== 'terra' || !u.dest || onTarget) {
        u.destFor = 'terra';
        const spot = this.workSpotNear(u, t.tx, t.ty, def.place && def.kind !== 'path')
          || this.interactSpot(u, target, reach) || this.approachSpot(u, target);
        this.moveUnitTo(u, spot.x, spot.y);
      }
      if (this.stepMove(u, dt) && this.distTo(u, target) > reach + 0.4) {
        this.notify('A Tereprendező nem ér oda.', 'warn');
        this.cancelTerraform(u);
        this.setTask(u, { type: 'idle' });
      }
      return;
    }

    u.path = null; u.dest = null; u.destFor = null;
    u.working = true;
    u.facing = Math.atan2(target.y - u.y, target.x - u.x);
    t.left -= dt;
    if (t.left > 0) return;

    // munka kesz
    const check = this.terraformCheck(u.player, t.action, t.tx, t.ty);
    if (!check.ok) {
      // ha csak valaki all a helyen, megvarjuk es felkerjuk, hogy lepjen odebb
      if (check.busy && (t.waited || 0) < 10) {
        t.waited = (t.waited || 0) + 0.6;
        t.left = 0.6;
        const bl = check.blocker;
        if (bl && bl !== u && bl.task.type === 'idle') {
          const spot = this.findFreeSpot(bl.x + (Math.random() - 0.5) * 4, bl.y + (Math.random() - 0.5) * 4, 1);
          this.setTask(bl, { type: 'move' });
          this.moveUnitTo(bl, spot.x, spot.y);
        }
        return;
      }
      this.cancelTerraform(u);
      this.notify(check.why, 'warn');
      this.setTask(u, { type: 'idle' });
      return;
    }
    let text = 'kész';
    if (def.place) {
      if (def.kind === 'path') { this.setPath(t.tx, t.ty, true); text = 'kikövezve'; }
      else if (def.kind === 'fence') {
        const f = this.createBuilding('fence', u.player, t.tx, t.ty, true);
        if (!f) { this.cancelTerraform(u); this.setTask(u, { type: 'idle' }); return; }
        text = 'felállítva';
      } else {
        const n = this.createNode(def.node, t.tx, t.ty);
        if (def.node === 'tree') n.sprout = this.time;
        text = def.node === 'tree' ? 'elültetve' : 'lerakva';
      }
    } else {
      if (def.kind === 'path') { this.setPath(t.tx, t.ty, false); text = 'felszedve'; }
      else {
        const occupant = this.occupantAt(t.tx, t.ty);
        if (occupant) { occupant.noRegrow = true; this.kill(occupant); }
        text = 'elbontva';
      }
    }
    this.effects.push({
      type: 'float', x: t.tx + 0.5, y: t.ty + 0.5, t: 0, dur: 1.1,
      text, res: def.kind === 'path' ? 'stone' : def.node === 'stone' ? 'stone' : 'wood',
    });
    this.addXp(u, 6);
    this.setTask(u, { type: 'idle' });
  }

  // Az uzenet annyi ideig marad kint, amennyi elolvasni kell: kb. 18 karakter
  // masodpercenkent, egy kis alapiddel. Rovid uzenet gyorsan eltunik, hosszu
  // marad, amig el nem olvastad.
  notify(text, kind = 'info') {
    const last = this.notifications[this.notifications.length - 1];
    if (last && last.text === text && this.time - last.t < 3) return;
    // A figyelmeztetes es a hibauzenet tovabb marad: azt tenyleg el kell
    // olvasni, kulonben nem derul ki, miert nem sikerult valami.
    const weight = (kind === 'warn' || kind === 'bad') ? 1.8 : 1;
    const dur = Math.min(18, (2.4 + String(text).length * 0.055) * weight);
    this.notifications.push({ id: NEXT_ID++, text, kind, t: this.time, dur });
    if (this.notifications.length > 6) this.notifications.shift();
  }

  // A lejart uzenetek eltunnek
  updateNotifications() {
    for (let i = this.notifications.length - 1; i >= 0; i--) {
      const n = this.notifications[i];
      if (this.time - n.t >= n.dur) this.notifications.splice(i, 1);
    }
  }

  // ------------------------------------------------------------ fo ciklus

  update(rawDt) {
    if (this.status !== 'playing') return;   // az ido megallithatatlanul telik
    const dt = Math.min(rawDt, 0.1);   // valos ido, gyorsitas nelkul
    this.time += dt;

    this.rebuildHash();
    this.pathBudget = 50;

    for (const b of this.buildings) this.updateBuilding(b, dt);
    for (const u of this.units) { u.working = false; this.updateUnit(u, dt); }
    this.resolveCollisions();
    this.updateProjectiles(dt);
    this.updateEffects(dt);
    this.updateNotifications();

    this.updateFood(dt);
    this.ensureSelection();

    this.regrowTimer -= dt;
    if (this.regrowTimer <= 0) { this.regrowTimer = 2; this.updateRegrow(); }

    for (const p of this.players) {
      if (!this.weRun(p.id)) continue;   // a szomszedok falvait nem mi futtatjuk
      p.employTimer -= dt;
      if (p.employTimer <= 0) {
        p.employTimer = 1.5;
        this.autoEmploy(p.id);
        this.rebalanceForFood(p.id);
        // A jatekos maga dont az aratasrol; csak a gepi ellenfel arat magatol.
        if (p.id !== this.humanPlayer) this.dispatchHarvesters(p.id);
      }
      if (!p.heroId && p.heroRespawnAt && this.time >= p.heroRespawnAt) this.respawnHero(p);
    }

    for (const ai of this.ai) ai.update(dt);
    if (this.raid) {
      const done = updateRaid(this);
      if (done && this.onRaidEnd) this.onRaidEnd(done);
    }
    this.checkVictory();
  }

  // Egy lakos igenyeinek ujraszamolasa (par masodpercenkent eleg)
  updateNeeds(u, dt) {
    u.needTimer = (u.needTimer ?? Math.random() * 3) - dt;
    if (u.needTimer > 0) return;
    u.needTimer = 3;

    const p = this.players[u.player];
    const home = u.home ? this.entities.get(u.home) : null;
    const hx = home ? home.x : u.x;
    const hy = home ? home.y : u.y;

    let safety = false;
    for (const s2 of this.units) {
      if (s2.player !== u.player || s2.def.civilian || s2.type === 'hero') continue;
      if ((s2.x - hx) ** 2 + (s2.y - hy) ** 2 < 18 * 18) { safety = true; break; }
    }
    if (!safety) {
      for (const b of this.buildings) {
        if (b.player !== u.player || b.type !== 'tower' || !b.built) continue;
        if ((b.x - hx) ** 2 + (b.y - hy) ** 2 < 18 * 18) { safety = true; break; }
      }
    }

    let comfort = false;
    if (home) {
      for (let x = home.tx - 1; x <= home.tx + home.size && !comfort; x++) {
        for (const y of [home.ty - 1, home.ty + home.size]) {
          if (this.hasPath(x, y)) { comfort = true; break; }
        }
      }
      for (let y = home.ty; y < home.ty + home.size && !comfort; y++) {
        for (const x of [home.tx - 1, home.tx + home.size]) {
          if (this.hasPath(x, y)) { comfort = true; break; }
        }
      }
    }

    let luxury = false;
    if (p.res.cloth > 0) {
      for (const b of this.buildings) {
        if (b.player !== u.player || !b.built || !b.def.serves) continue;
        if ((b.x - hx) ** 2 + (b.y - hy) ** 2 < b.def.serves * b.def.serves) { luxury = true; break; }
      }
    }

    u.needs = {
      food: !p.starving && p.res.food > 0,
      job: !!u.job,
      home: !!home && home.level >= 2,
      safety,
      comfort,
      luxury,
    };
    let met = 0;
    for (const n of NEEDS) if (u.needs[n.key]) met++;
    u.happiness = met / NEEDS.length;
  }

  // Elelem-fogyasztas es ehinseg. Ha elfogy az elelem, a lakosok elpusztulnak.
  // Hany lakos van EBREN? Aki alszik, az nem eszik.
  awakeCitizens(playerId) {
    let n = 0;
    for (const u of this.units) {
      if (u.player !== playerId || u.type !== 'citizen' || u.dead) continue;
      if (u.task.type === 'sleep' || u.inside) continue;
      n++;
    }
    return n;
  }

  updateFood(dt) {
    for (const p of this.players) {
      if (!this.weRun(p.id)) continue;      // a szomszedok keszletehez nem nyulunk
      if (p.defeated || p.citizens === 0) { p.starveTimer = 0; continue; }
      // Ejszaka a falu alszik — olyankor nem fogy az elelem.
      const eaters = this.awakeCitizens(p.id);
      p.awake = eaters;
      if (eaters === 0) { p.starveTimer = 0; continue; }
      p.res.food -= eaters * FOOD_PER_CITIZEN * dt;
      if (p.res.food > 0) {
        if (p.starving && p.id === this.humanPlayer) this.notify('Van újra élelem — az éhínség véget ért.', 'good');
        p.starving = false;
        p.starveTimer = 0;
        continue;
      }
      p.res.food = 0;
      if (!p.starving) {
        p.starving = true;
        p.starveTimer = STARVE_INTERVAL;
        if (p.id === this.humanPlayer) {
          this.notify('Elfogyott az élelem! A lakosok éhezni kezdenek.', 'bad');
        }
      }
      p.starveTimer -= dt;
      if (p.starveTimer <= 0) {
        p.starveTimer = STARVE_INTERVAL;
        const victims = this.units.filter((u) => u.player === p.id && u.type === 'citizen');
        if (victims.length) {
          const v = victims[(Math.random() * victims.length) | 0];
          this.effects.push({ type: 'float', x: v.x, y: v.y, t: 0, dur: 1.4, text: 'éhen halt', res: 'food' });
          this.kill(v);
          if (p.id === this.humanPlayer) this.notify('Egy lakos éhen halt!', 'bad');
        }
      }
    }
  }

  // Kivagott fak ujranovese. Ha a hely eppen foglalt, kesobb probalkozunk.
  updateRegrow() {
    for (let i = this.regrow.length - 1; i >= 0; i--) {
      const r = this.regrow[i];
      if (this.time < r.at) continue;
      if (this.canRegrow(r.tx, r.ty)) {
        const n = this.createNode(r.type, r.tx, r.ty);
        n.sprout = this.time;
        this.regrow.splice(i, 1);
      } else {
        r.at = this.time + 20;
      }
    }
  }

  canRegrow(x, y) {
    if (!this.inBounds(x, y)) return false;
    const c = this.chunkAt(x, y);
    const i = this.localIdx(x, y);
    if (c.terrain[i] === TERRAIN.WATER || c.occ[i] !== 0) return false;
    // ne hajtson ki senki labara, se a telepules kozepere
    for (const u of this.queryUnits(x + 0.5, y + 0.5, 1.2)) {
      if (Math.abs(u.x - (x + 0.5)) < 1 && Math.abs(u.y - (y + 0.5)) < 1) return false;
    }
    for (const b of this.buildings) {
      if (x >= b.tx - 2 && x < b.tx + b.size + 2 && y >= b.ty - 2 && y < b.ty + b.size + 2) return false;
    }
    return true;
  }

  respawnHero(p) {
    const hall = this.townhallOf(p.id);
    if (!hall) { p.heroRespawnAt = 0; return; }
    const spot = this.findFreeSpot(hall.x, hall.y, 2);
    const hero = this.createUnit('hero', p.id, spot.x, spot.y, p.heroXp);
    p.heroId = hero.id;
    p.heroRespawnAt = 0;
    if (p.id === this.humanPlayer) {
      this.notify('A Hős visszatért!', 'good');
      this.ensureSelection();
    }
  }

  updateBuilding(b, dt) {
    // A szomszedok falui csak kepek: nem termelnek es nem nonek nalunk.
    if (b.remote) return;
    if (b.hurtTimer > 0) b.hurtTimer -= dt;

    if (!b.built) {
      if (b.player === this.humanPlayer && !b.warnedIdle
          && this.time - (b.lastBuilder ?? b.createdAt ?? 0) > 12) {
        b.warnedIdle = true;
        this.notify(`${b.def.name}: áll az építkezés — küldj oda embereket.`, 'warn');
      }
      return;
    }

    // --- haz: ado + lakosnevelés
    if (b.type === 'house') {
      const lv = this.lvl(b);
      b.tax = Math.min(lv.taxCap, b.tax + lv.tax * dt);
      let own = this.units.filter((u) => u.home === b.id).length;

      // eloszor a hajlektalanokat fogadjuk be (pl. lebontott haz lakoit)
      if (own < lv.citizens) {
        for (const u of this.units) {
          if (own >= lv.citizens) break;
          if (u.player !== b.player || u.type !== 'citizen') continue;
          if (u.home && this.entities.get(u.home)) continue;
          u.home = b.id;
          own++;
        }
      }

      if (own < lv.citizens) {
        b.citizenTimer -= dt;
        if (b.citizenTimer <= 0) {
          if (this.canAfford(b.player, b.def.citizenCost)) {
            this.pay(b.player, b.def.citizenCost);
            const spot = this.findFreeSpot(b.x, b.y, 2);
            const u = this.createUnit('citizen', b.player, spot.x, spot.y);
            u.home = b.id;
            this.addVillageXp(b.player, 'citizen');
            b.citizenTimer = b.def.citizenTime * (1.5 - 0.5 * this.houseHappiness(b));
            b.noFood = false;
            if (b.player === this.humanPlayer) {
              this.effects.push({ type: 'float', x: b.x, y: b.ty, t: 0, dur: 1.1, text: '+1 lakos', res: 'food' });
            }
          } else {
            b.citizenTimer = 2;
            b.noFood = true;
          }
        }
      } else {
        b.citizenTimer = b.def.citizenTime;
        b.noFood = false;
      }
    }

    // --- kepzesi sor
    if (b.queue.length) {
      const p = this.players[b.player];
      if (p.soldiers < p.soldierCap) {
        b.popBlocked = false;
        const q = b.queue[0];
        q.timeLeft -= dt;
        if (q.timeLeft <= 0) {
          b.queue.shift();
          const spot = this.findFreeSpot(b.x, b.y, Math.ceil(b.size / 2));
          const u = this.createUnit(q.type, b.player, spot.x, spot.y);
          if (b.rally) {
            this.setTask(u, { type: 'move' });
            this.moveUnitTo(u, b.rally.x, b.rally.y);
          }
        }
      } else {
        b.popBlocked = true;
      }
    } else {
      b.popBlocked = false;
    }

    // --- vedelmi epulet
    const lv = this.lvl(b);
    if (lv.atk) {
      b.cooldown -= dt;
      if (b.cooldown <= 0) {
        const t = this.findEnemyNear(b.player, b.x, b.y, lv.range + b.radius, false)
          || this.findEnemyNear(b.player, b.x, b.y, lv.range + b.radius, true);
        if (t) {
          b.cooldown = lv.rate;
          this.fireProjectile(b, t, lv.atk);
        }
      }
    }

    // --- szantofold: a vetes a VALOS ora szerint erik
    if (b.def.farmland && b.crop) b.growth = this.cropGrowth(b);

    // --- uzem: a gyartosor elso eleme keszul
    if (b.def.recipes) this.updateCraft(b, dt);

    // --- nincs nyersanyag a kornyeken?
    if (b.def.work && !b.def.work.self && !b.def.work.craft) {
      b.warnTimer -= dt;
      if (b.warnTimer <= 0) {
        b.warnTimer = 3;
        b.warning = this.findWorkNode(b) ? null : 'Nincs a közelben nyersanyag!';
      }
      // ha tartosan nincs mit kitermelni, ne acsorogjanak ott a lakosok
      if (b.warning) {
        b.emptySince = b.emptySince || this.time;
        if (this.time - b.emptySince > 12 && b.workers.length) {
          for (const id of [...b.workers]) {
            const u = this.entities.get(id);
            this.unemploy(u || { job: b.id, id });
            if (u) this.setTask(u, { type: 'idle' });
          }
          if (b.player === this.humanPlayer) {
            this.notify(`${b.def.name}: kifogyott a környék — a lakosok új munkát keresnek.`, 'warn');
          }
        }
      } else b.emptySince = 0;
    } else if (b.warning) b.warning = null;
  }

  // Beragadas-orzo: ha egy egysegnek mozognia kellene, de tobb masodperce
  // egy helyben all, kirantjuk a helyzetbol (uj ut, uj cel, vegso esetben
  // utat vag maganak).
  watchdog(u, dt) {
    u.wdTimer = (u.wdTimer || 0) + dt;
    if (u.wdTimer < 1) return;
    u.wdTimer = 0;

    const moved = Math.hypot(u.x - (u.wdX ?? u.x), u.y - (u.wdY ?? u.y));
    u.wdX = u.x; u.wdY = u.y;
    // ha tenylegesen halad, minden szamlalo nullazodik
    if (moved > 0.25) { u.wdStall = 0; u.wdCount = 0; return; }

    // all — de kell-e neki egyaltalan mozognia? (a dolgozo/alvo nem gond)
    const needsMove = (!!u.dest || u.task.type === 'sleep') && !u.inside && !u.task.outside;
    if (!needsMove) { u.wdStall = 0; return; }   // a wdCount szandekosan megmarad

    u.wdStall = (u.wdStall || 0) + 1;
    if (u.wdStall < 5) return;                   // 5 masodperc egy helyben
    u.wdStall = 0;
    u.wdCount = (u.wdCount || 0) + 1;
    this.unstick(u, u.wdCount);
  }

  // Ha egy egyseg olyan zsebbe szorult, ahonnan sehova nem vezet ut
  // (korbeepitettek), atlep a legkozelebbi elerheto mezore.
  escapePocket(u) {
    const set = this.reachSet(u.player);
    const cx = Math.floor(u.x), cy = Math.floor(u.y);
    for (let r = 1; r <= 14; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx, y = cy + dy;
          if (!this.isPassable(x, y)) continue;
          if (set && !set.has(tileKey(x, y))) continue;
          u.x = x + 0.5; u.y = y + 0.5;
          u.path = null; u.dest = null; u.destFor = null;
          u.pathBlockedUntil = 0; u.pathFails = 0; u.stuck = 0;
          this.effects.push({ type: 'death', x: u.x, y: u.y, t: 0, dur: 0.4, color: '#cfe3ff' });
          return true;
        }
      }
    }
    return false;
  }

  unstick(u, level = 1) {
    u.path = null; u.dest = null; u.destFor = null;
    u.pathBlockedUntil = 0; u.stuck = 0;
    u.pathFails = 0;

    // 2. korben akadalyt bontunk, 3.-tol pedig biztosan kiszabaditjuk
    if (level >= 2 || (u.pathFails || 0) >= 3) this.freeIfTrapped(u, 0, true);
    if (level >= 3) {
      this.escapePocket(u);
      u.wdCount = 0;
    }

    switch (u.task.type) {
      case 'work':
        u.task.nodeId = null;          // keressen masik lelohelyet
        break;
      case 'gather': {
        const src = this.entities.get(u.task.targetId);
        if (src) src.blockedUntil = this.time + 30;
        const res = u.task.res || (src && src.res);
        const next = res ? this.findNearestNode(res, u.x, u.y, 30, src) : null;
        if (next) this.setTask(u, { type: 'gather', targetId: next.id, res });
        else this.setTask(u, { type: 'idle' });
        break;
      }
      case 'tax': {
        const h = this.entities.get(u.task.hid);
        if (h) { h.taxBlockedUntil = this.time + 60; h.taxClaimedBy = null; }
        this.setTask(u, { type: 'idle' });
        break;
      }
      case 'attack': {
        const t = this.entities.get(u.task.targetId);
        if (t) { u.avoidTarget = t.id; u.avoidUntil = this.time + 25; }
        this.setTask(u, { type: 'idle' });
        break;
      }
      case 'build':
      case 'terraform':
        if (u.task.type === 'terraform') this.cancelTerraform(u);
        this.setTask(u, { type: 'idle' });
        break;
      case 'sleep':
        u.destFor = null;              // ujraprobalja a hazat
        break;
      default:
        this.setTask(u, { type: 'idle' });
    }
  }

  // Ha egy egyseg minden iranyban zart mezot lat, utat vag maganak.
  freeIfTrapped(u, dt, force = false) {
    if (!force) {
      u.trapTimer = (u.trapTimer || Math.random() * 3) - dt;
      if (u.trapTimer > 0) return;
    }
    u.trapTimer = 2.5;
    const cx = Math.floor(u.x), cy = Math.floor(u.y);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

    let free = 0;
    for (const [dx, dy] of dirs) if (this.isPassable(cx + dx, cy + dy)) free++;
    // teljesen zart mezo, tobbszor sikertelen utkereses, vagy az orzo kuldte
    const trapped = force || free === 0 || (u.pathFails || 0) >= 3;
    if (!trapped) return;

    // a cel iranyaban vagunk utat: a legjobb szogu szomszedos lelohelyet bontjuk
    const goal = u.lastGoal || u.dest;
    let best = null, bestScore = -Infinity;
    for (const [dx, dy] of dirs) {
      const e = this.occupantAt(cx + dx, cy + dy);
      if (!e || e.kind !== 'node') continue;
      let score = 0;
      if (goal) {
        const gx = goal.x - u.x, gy = goal.y - u.y;
        const len = Math.hypot(gx, gy) || 1;
        score = (dx * gx + dy * gy) / (len * Math.hypot(dx, dy));
      }
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (!best) return;
    this.kill(best);
    u.pathFails = 0;
    u.pathBlockedUntil = 0;
    if (u.player === this.humanPlayer) {
      this.effects.push({ type: 'float', x: u.x, y: u.y - 0.5, t: 0, dur: 1.0, text: 'utat vág', res: 'wood' });
    }
  }

  // A lakosok napirendje: sotetedeskor hazamennek, hajnalban munkaba allnak
  updateSchedule(u) {
    if (u.type !== 'citizen') return;
    const night = this.isNight();
    if (night && u.task.type !== 'sleep') {
      this.setTask(u, { type: 'sleep' });
    } else if (!night && u.task.type === 'sleep') {
      u.inside = false;
      if (u.job && this.entities.get(u.job)) this.setTask(u, { type: 'work', bid: u.job, nodeId: null });
      else this.setTask(u, { type: 'idle' });
    }
  }

  // Hazamegy es lefekszik. Aki bejutott a hazba, azt nem is rajzoljuk.
  taskSleep(u, dt) {
    const home = u.home ? this.entities.get(u.home) : null;
    const target = home || this.townhallOf(u.player);
    if (!target || u.task.outside) { u.inside = false; u.dest = null; return; }
    const reach = u.radius + DROPOFF_REACH;
    if (this.distTo(u, target) > reach) {
      u.inside = false;
      if (u.destFor !== target.id || !u.dest) {
        u.destFor = target.id;
        const spot = this.interactSpot(u, target, reach) || this.approachSpot(u, target);
        this.moveUnitTo(u, spot.x, spot.y);
      }
      this.stepMove(u, dt);
      // ha nem talal haza, a szabad eg alatt alszik el
      if ((u.pathFails || 0) >= 2) { u.task.outside = true; u.dest = null; u.path = null; }
      return;
    }
    // hazaert: bebujik
    u.path = null; u.dest = null; u.destFor = null;
    u.inside = true;
    u.x = target.x + (u.id % 3 - 1) * 0.2;
    u.y = target.y + 0.2;
  }

  // Uzemi termeles: a sor elso eleme keszul, ha van alapanyag es dolgozo.
  updateCraft(b, dt) {
    const q = b.craftQueue;
    if (!q.length) { b.craftWarning = null; return; }
    const item = q[0];
    const r = b.def.recipes.find((x) => x.key === item.key);
    if (!r) { q.shift(); return; }

    if (!item.paid) {
      if (!this.canAfford(b.player, r.in)) {
        b.craftWarning = 'Nincs alapanyag: ' + this.resName(this.missingResource(b.player, r.in));
        return;
      }
      this.pay(b.player, r.in);
      item.paid = true;
    }

    // csak az epuletnel tartozkodo dolgozok szamitanak
    let skill = 0;
    for (const id of b.workers) {
      const u = this.entities.get(id);
      if (!u || u.task.type !== 'work') continue;
      if (this.distTo(u, b) > u.radius + BUILD_REACH + 0.5) continue;
      skill += 1 + LEVEL_GAIN.rate * (u.level - 1);
    }
    if (skill <= 0) { b.craftWarning = 'Nincs itt dolgozó'; return; }
    b.craftWarning = null;

    const lv = this.lvl(b);
    item.progress = (item.progress || 0) + (dt * skill * (lv.rate || 1)) / r.time;
    if (item.progress < 1) return;

    q.shift();
    this.addRes(b.player, r.out, r.amount);
    this.addVillageXp(b.player, 'craft');
    for (const id of b.workers) {
      const u = this.entities.get(id);
      if (u) this.addXp(u, 4);
    }
    if (b.player === this.humanPlayer) {
      this.effects.push({
        type: 'float', x: b.x, y: b.ty, t: 0, dur: 1.2,
        text: '+' + r.amount, res: r.out,
      });
    }
  }

  // ---------------------------------------------------------- tavollet
  //
  // Amig nem vagy fent, a falud nem dolgozik — de a NOVENY attol meg no, es
  // a kivagott fa is visszanő. Ezt vezetjuk at, amikor visszaterek.
  //
  // Szandekosan CSAK ezt: termelni, enni, adot szedni nem fognak nelkuled,
  // kulonben tavollet alatt akar ehen is halhatna a falu.
  advanceOffline(seconds) {
    const away = Math.max(0, Math.min(seconds || 0, 30 * 24 * 3600));   // max 30 nap
    if (away < 5) return null;

    this.time += away;

    // A vetes a valos orahoz van kotve, szoval magatol a helyen van —
    // itt csak megnezzuk, mi ert be, amig tavol voltal.
    let ripened = 0, growing = 0;
    for (const b of this.buildings) {
      if (b.player !== this.humanPlayer || !b.def.farmland || !b.crop) continue;
      const before = b.growth;
      b.growth = this.cropGrowth(b);
      if (b.growth >= 1) { if (before < 1) ripened++; } else growing++;
    }

    // a kivagott fak es sziklak visszanonek, ha lejart az idejuk
    const before = this.nodes.length;
    this.updateRegrow();
    const regrown = this.nodes.length - before;

    return { seconds: away, ripened, growing, regrown };
  }

  // ------------------------------------------------------------- falu szintje

  addVillageXp(player, kind, mult = 1) {
    const p = this.players[player];
    if (!p || p.level >= VILLAGE_MAX) { if (p) p.xp += (VILLAGE_XP_GAIN[kind] || 0) * mult; return; }
    p.xp += (VILLAGE_XP_GAIN[kind] || 0) * mult;
    while (p.level < VILLAGE_MAX && p.xp >= VILLAGE_XP[p.level]) {
      p.level++;
      p.levelFlash = this.time;
      if (player === this.humanPlayer) {
        const before = fieldCap(p.level - 1), now = fieldCap(p.level);
        this.notify(`A falu ${p.level}. szintre lépett!`, 'good');
        if (now > before) this.notify(`+${now - before} szántóföld-parcella (összesen ${now}).`, 'good');
        const hall = this.townhallOf(player);
        if (hall) {
          this.effects.push({
            type: 'float', x: hall.x, y: hall.y, t: 0, dur: 2,
            text: `⭐ ${p.level}. szint`, res: 'gold',
          });
        }
      }
    }
  }

  fieldsOf(player) {
    return this.buildings.filter((b) => b.player === player && b.def.farmland);
  }

  fieldCapOf(player) { return fieldCap(this.players[player].level); }

  // ------------------------------------------------------------ foldmuveles

  // Mennyire ert be a vetes? A valos orahoz kotve: akkor is halad, ha a ful
  // hatterben van, ha akad a gep, vagy ha eppen ki vagy lepve.
  cropGrowth(b) {
    if (!b || !b.crop) return 0;
    const c = CROPS[b.crop];
    if (!c) return 0;
    if (!b.plantedAt) {
      // regi mentes: a meglevo allasbol szamoljuk vissza az ultetes idejet
      b.plantedAt = this.now() - (b.growth || 0) * c.time * 1000;
    }
    const sec = (this.now() - b.plantedAt) / 1000;
    return Math.max(0, Math.min(1, sec / c.time));
  }

  // Vetes egy szantofoldbe (1 vetomagot hasznal el)
  plantField(b, cropKey) {
    if (this.readOnly) return false;
    if (!b || !b.def.farmland || !b.built) return false;
    if (b.crop) {
      if (b.player === this.humanPlayer) this.notify('Ebben a földben már van vetés.', 'warn');
      return false;
    }
    const c = CROPS[cropKey];
    if (!c) return false;
    const p = this.players[b.player];
    if (p.res[c.seed] < 1) {
      if (b.player === this.humanPlayer) this.notify(`Nincs több ${c.name.toLowerCase()}mag.`, 'warn');
      return false;
    }
    p.res[c.seed] -= 1;
    b.crop = cropKey;
    b.growth = 0;
    // A veteshez a VALOS orat jegyezzuk fel. Az eres innentol attol fugg,
    // mennyi ido telt el a vilagban — nem attol, hany kepkockat szamoltunk.
    b.plantedAt = this.now();
    if (b.player === this.humanPlayer) {
      this.effects.push({ type: 'float', x: b.x, y: b.y, t: 0, dur: 0.9, text: c.icon, res: 'wood' });
    }
    return true;
  }

  // Minden ures fold bevetese ugyanazzal
  plantAll(player, cropKey) {
    if (this.readOnly) return 0;
    let n = 0;
    for (const b of this.buildings) {
      if (b.player !== player || !b.def.farmland || !b.built || b.crop) continue;
      if (!this.plantField(b, cropKey)) break;
      n++;
    }
    if (n && player === this.humanPlayer) {
      this.notify(`${n} földbe került ${CROPS[cropKey].name.toLowerCase()}.`, 'good');
    }
    return n;
  }

  // A jatekos kattintasara indul: elkuldjuk a legalkalmasabb egyseget aratni.
  harvestField(b, preferId = null, taken = null) {
    if (this.readOnly) return false;
    // uj kezi parancs: az eddigi aratasi sor ervenyet veszti
    if (!taken) for (const x of this.units) if (x.player === (b && b.player)) x.harvestQueue = null;
    if (!b || !b.def.farmland || !b.crop || b.growth < 1) return false;
    const pref = preferId ? this.entities.get(preferId) : null;
    let u = null;
    if (pref && pref.kind === 'unit' && pref.player === b.player
        && (pref.type === 'hero' || pref.type === 'citizen')
        && !(taken && taken.has(pref.id))) {
      u = pref;
    } else {
      const cand = this.units.filter((x) => {
        if (x.player !== b.player || x.inside) return false;
        if (taken && taken.has(x.id)) return false;
        // aki mar egy masik parcellan dolgozik, azt nem rantjuk el
        if (x.task.type === 'harvest' && x.task.fid !== b.id) return false;
        if (x.type === 'hero') return x.task.type !== 'attack';
        return x.type === 'citizen' && x.task.type !== 'sleep';
      });
      const cost = (x) => (x.job ? 10 : 0) + (x.type === 'hero' ? -6 : 0)
        + Math.hypot(x.x - b.x, x.y - b.y);
      cand.sort((a, c) => cost(a) - cost(c));
      u = cand[0] || null;
    }
    if (!u) {
      if (b.player === this.humanPlayer) this.notify('Nincs, aki learassa — kell egy lakos vagy a hős.', 'warn');
      return false;
    }
    b.harvester = u.id;
    u.returnJob = u.job || null;
    this.setTask(u, { type: 'harvest', fid: b.id, left: 2 });
    if (taken) taken.add(u.id);
    return true;
  }

  // Minden beert parcellat learatunk (a felso sav gombja hivja)
  harvestAll(player) {
    if (this.readOnly) return 0;
    const busy = new Set(
      this.units.filter((u) => u.task.type === 'harvest').map((u) => u.task.fid)
    );
    const ready = this.buildings.filter(
      (b) => b.player === player && b.def.farmland && b.crop && b.growth >= 1 && !busy.has(b.id)
    );
    if (!ready.length) return 0;

    const taken = new Set();
    let n = 0;
    for (const b of ready) if (this.harvestField(b, null, taken)) n++;

    // Akinek nem jutott ember, azt sorba allitjuk a mar kikuldottek moge.
    const rest = ready.slice(n);
    if (rest.length && taken.size) {
      const crew = [...taken];
      rest.forEach((b, i) => {
        const u = this.entities.get(crew[i % crew.length]);
        if (!u) return;
        (u.harvestQueue || (u.harvestQueue = [])).push(b.id);
        n++;
      });
    }
    if (player === this.humanPlayer) {
      if (n) this.notify(`${n} parcella aratása elindult.`, 'good');
      else this.notify('Nincs szabad ember az aratáshoz.', 'warn');
    }
    return n;
  }

  // Beert foldekhez lakost kuldunk (rovid munka, utana visszamegy dolgozni)
  dispatchHarvesters(player) {
    const ready = this.buildings.filter(
      (b) => b.player === player && b.def.farmland && b.crop && b.growth >= 1
        && (!b.harvester || !this.entities.get(b.harvester))
    );
    if (!ready.length) return;
    const busy = new Set(
      this.units.filter((u) => u.task.type === 'harvest').map((u) => u.task.fid)
    );
    // A hos csak akkor segit be, ha eppen semmi dolga — nehogy elrantsuk
    // egy folyamatban levo parancsrol.
    const free = this.units.filter((u) => {
      if (u.player !== player || u.inside || u.task.type === 'harvest') return false;
      if (u.type === 'hero') return u.task.type === 'idle';
      return u.type === 'citizen' && u.task.type !== 'sleep';
    });
    if (!free.length) return;

    for (const b of ready) {
      if (busy.has(b.id)) continue;
      // a legkozelebbi, leheto legkevesbe elfoglalt lakos
      const cost = (u) => (u.job ? 10 : 0) + (u.type === 'hero' ? -6 : 0)
        + Math.hypot(u.x - b.x, u.y - b.y);
      free.sort((a, c) => cost(a) - cost(c));
      const u = free.shift();
      if (!u) break;
      b.harvester = u.id;
      u.returnJob = u.job || null;
      this.setTask(u, { type: 'harvest', fid: b.id, left: 2 });
      if (!free.length) break;
    }
  }

  taskHarvest(u, dt) {
    const b = this.entities.get(u.task.fid);
    if (!b || b.dead || !b.crop || b.growth < 1) {
      this.backToWork(u);
      return;
    }
    const reach = u.radius + BUILD_REACH;
    if (this.distTo(u, b) > reach) {
      if (u.destFor !== b.id || !u.dest) {
        u.destFor = b.id;
        const spot = this.interactSpot(u, b, reach) || this.approachSpot(u, b);
        this.moveUnitTo(u, spot.x, spot.y);
      }
      this.stepMove(u, dt);
      return;
    }
    u.path = null; u.dest = null; u.destFor = null;
    u.working = true;
    u.facing = Math.atan2(b.y - u.y, b.x - u.x);
    u.task.left -= dt;
    if (u.task.left > 0) return;

    const c = CROPS[b.crop];
    this.addRes(u.player, c.key, c.yield);
    this.addRes(u.player, c.seed, c.seeds);
    this.addXp(u, 5);
    this.addVillageXp(u.player, 'harvest');
    if (u.player === this.humanPlayer) {
      this.effects.push({
        type: 'float', x: b.x, y: b.y, t: 0, dur: 1.2,
        text: `+${c.yield} ${c.icon}  +${c.seeds}🌱`, res: 'wood',
      });
    }
    b.crop = null;
    b.growth = 0;
    b.plantedAt = 0;
    b.harvester = null;
    this.backToWork(u);
  }

  backToWork(u) {
    // ha a jatekos tobb parcellat is kijelolt, jon a kovetkezo
    while (u.harvestQueue && u.harvestQueue.length) {
      const next = this.entities.get(u.harvestQueue.shift());
      if (next && !next.dead && next.crop && next.growth >= 1) {
        next.harvester = u.id;
        this.setTask(u, { type: 'harvest', fid: next.id, left: 2 });
        return;
      }
    }
    const job = u.job || u.returnJob;
    u.returnJob = null;
    if (job && this.entities.get(job)) this.setTask(u, { type: 'work', bid: job, nodeId: null });
    else this.setTask(u, { type: 'idle' });
  }

  // A jatekos valaszt receptet -> bekerul a sorba
  queueCraft(b, recipeKey) {
    if (this.readOnly) return false;
    if (!b.def.recipes || !b.built) return false;
    if (b.craftQueue.length >= b.slots) {
      if (b.player === this.humanPlayer) this.notify('Nincs szabad gyártóhely.', 'warn');
      return false;
    }
    const r = b.def.recipes.find((x) => x.key === recipeKey);
    if (!r) return false;
    b.craftQueue.push({ key: recipeKey, progress: 0, paid: false });
    return true;
  }

  cancelCraft(b, index) {
    if (this.readOnly) return false;
    const item = b.craftQueue[index];
    if (!item) return;
    const r = b.def.recipes.find((x) => x.key === item.key);
    if (item.paid && r) this.refund(b.player, r.in);   // a felhasznalt alapanyag visszajar
    b.craftQueue.splice(index, 1);
  }

  unlockSlot(b) {
    if (this.readOnly) return false;
    if (!b.def.recipes || b.slots >= CRAFT_SLOTS_MAX) return false;
    b.slots++;
    if (b.player === this.humanPlayer) this.notify(`${b.def.name}: ${b.slots}. gyártóhely feloldva.`, 'good');
    return true;
  }

  updateUnit(u, dt) {
    this.freeIfTrapped(u, dt);
    this.watchdog(u, dt);
    if (u.type === 'citizen') this.updateNeeds(u, dt);
    this.updateSchedule(u);
    if (u.hurtTimer > 0) u.hurtTimer -= dt;
    if (u.cooldown > 0) u.cooldown -= dt;
    if (u.attackAnim > 0) u.attackAnim -= dt;
    u.anim += dt;

    switch (u.task.type) {
      case 'idle': this.taskIdle(u, dt); break;
      case 'move': this.taskMove(u, dt); break;
      case 'attackMove': this.taskAttackMove(u, dt); break;
      case 'gather': this.taskGather(u, dt); break;
      case 'work': this.taskWork(u, dt); break;
      case 'build': this.taskBuild(u, dt); break;
      case 'attack': this.taskAttack(u, dt); break;
      case 'tax': this.taskTax(u, dt); break;
      case 'terraform': this.taskTerraform(u, dt); break;
      case 'guardPost': break;
      case 'harvest': this.taskHarvest(u, dt); break;
      case 'sleep': this.taskSleep(u, dt); break;
      default: this.setTask(u, { type: 'idle' });
    }
  }

  taskIdle(u, dt) {
    u.scanTimer -= dt;
    if (u.scanTimer > 0) return;
    u.scanTimer = 0.6;

    if (!u.def.civilian && u.type !== 'hero') {
      const avoid = u.avoidUntil > this.time ? u.avoidTarget : null;
      const e = this.findEnemyNear(u.player, u.x, u.y, this.sightOf(u), false, avoid);
      if (e) { this.setTask(u, { type: 'attack', targetId: e.id, guard: { x: u.x, y: u.y } }); return; }
    }
    if (u.def.taxer) {
      const house = this.bestTaxHouse(u);
      if (house) { this.setTask(u, { type: 'tax', hid: house.id }); return; }
    }
    if (u.type === 'citizen' && !u.job) {
      const b = this.buildings.find(
        (x) => x.player === u.player && x.built && x.def.work && !x.warning
          && x.workers.length < this.workerCap(x)
      );
      if (b) this.employ(u, b);
    }
  }

  // Egy haz lakoinak atlagos elegedettsege
  houseHappiness(b) {
    let sum = 0, n = 0;
    for (const u of this.units) {
      if (u.home !== b.id) continue;
      sum += u.happiness ?? 0.5;
      n++;
    }
    return n ? sum / n : 0.5;
  }

  bestTaxHouse(u) {
    if (!this.townhallOf(u.player)) return null;
    let best = null, bestScore = -Infinity;
    for (const b of this.buildings) {
      if (b.player !== u.player || b.type !== 'house' || !b.built) continue;
      if (b.tax < TAX_MIN) continue;
      if (b.taxBlockedUntil > this.time) continue;   // ide nemreg nem jutottunk el
      if (b.taxClaimedBy && b.taxClaimedBy !== u.id && this.entities.get(b.taxClaimedBy)) continue;
      const score = b.tax - Math.hypot(b.x - u.x, b.y - u.y) * 0.4;
      if (score > bestScore) { bestScore = score; best = b; }
    }
    if (best) best.taxClaimedBy = u.id;
    return best;
  }

  taskMove(u, dt) {
    if (this.stepMove(u, dt)) this.setTask(u, { type: 'idle' });
  }

  taskAttackMove(u, dt) {
    u.scanTimer -= dt;
    if (u.scanTimer <= 0) {
      u.scanTimer = 0.4;
      const e = this.findEnemyNear(u.player, u.x, u.y, this.sightOf(u), true);
      if (e && !u.def.civilian) {
        const dest = u.dest;
        this.setTask(u, { type: 'attack', targetId: e.id, resume: dest });
        return;
      }
    }
    if (this.stepMove(u, dt)) this.setTask(u, { type: 'idle' });
  }

  // A hos kozvetlenul termel: amit kitermel, azonnal a keszletbe kerul
  taskGather(u, dt) {
    const t = u.task;
    const src = this.entities.get(t.targetId);
    if (!src || src.amount <= 0) {
      const next = t.res ? this.findNearestNode(t.res, u.x, u.y, 18) : null;
      if (next) {
        u.task = { type: 'gather', targetId: next.id, res: t.res };
        u.destFor = null; u.path = null; u.dest = null;
        return;
      }
      this.setTask(u, { type: 'idle' });
      return;
    }
    const reach = u.radius + GATHER_REACH;
    if (this.distTo(u, src) > reach) {
      const giveUp = () => {
        src.blockedUntil = this.time + 40;
        const next = this.findNearestNode(src.res, u.x, u.y, 24, src);
        if (next) {
          u.task = { type: 'gather', targetId: next.id, res: src.res };
          u.destFor = null; u.path = null; u.dest = null;
        } else this.setTask(u, { type: 'idle' });
      };
      if (u.destFor !== src.id || !u.dest) {
        const spot = this.interactSpot(u, src, reach);
        if (!spot) { giveUp(); return; }
        u.destFor = src.id;
        this.moveUnitTo(u, spot.x, spot.y);
      }
      if (this.stepMove(u, dt) && this.distTo(u, src) > reach + 0.35) giveUp();
      return;
    }

    u.path = null; u.dest = null; u.destFor = null;
    u.facing = Math.atan2(src.y - u.y, src.x - u.x);
    u.working = true;
    const cap = this.storageCap(u.player);
    const p = this.players[u.player];
    const space = Math.max(0, cap - p.res[src.res]);
    const amount = Math.min(this.unitGather(u) * dt, src.amount, space);
    if (amount <= 0) {
      // tele a raktar: nem termelunk tovabb
      u.working = false;
      if (this.time - (this._fullWarn || -99) > 15 && u.player === this.humanPlayer) {
        this._fullWarn = this.time;
        this.notify(`Megtelt a raktár (${this.resName(src.res)})! Építs Raktárt.`, 'warn');
      }
      return;
    }
    src.amount -= amount;
    this.addRes(u.player, src.res, amount);
    u.gatherAcc += amount;
    if (u.gatherAcc >= 10) {
      u.gatherAcc -= 10;
      this.addXp(u, 4);
      if (u.player === this.humanPlayer) {
        this.effects.push({ type: 'float', x: u.x, y: u.y - 0.6, t: 0, dur: 0.8, text: '+10', res: src.res });
      }
    }
    if (src.amount <= 0) this.kill(src);
  }

  // Lakos munkahelyen: lelohely -> gyujtes -> vissza az epulethez
  taskWork(u, dt) {
    const t = u.task;
    const b = this.entities.get(t.bid);
    if (!b || b.dead || !b.built || !b.def.work) {
      this.unemploy(u);
      this.setTask(u, { type: 'idle' });
      return;
    }
    const work = b.def.work;
    const lv = this.lvl(b);
    const mood = 0.75 + 0.5 * (u.happiness ?? 0.5); // elegedett lakos gyorsabban dolgozik
    const rate = this.unitGather(u) * (lv.rate || 1) * mood;
    const cap = u.def.capacity;

    if (work.craft) {
      // uzemi munka: eleg az epuletnel allni, a termelest az epulet vegzi
      const reach = u.radius + BUILD_REACH;
      if (this.distTo(u, b) > reach) {
        if (u.destFor !== b.id || !u.dest) {
          u.destFor = b.id;
          const spot = this.interactSpot(u, b, reach) || this.approachSpot(u, b);
          this.moveUnitTo(u, spot.x, spot.y);
        }
        this.stepMove(u, dt);
        return;
      }
      u.path = null; u.dest = null; u.destFor = null;
      u.working = true;
      u.facing = Math.atan2(b.y - u.y, b.x - u.x);
      return;
    }

    if (work.self) {
      const reach = u.radius + BUILD_REACH;
      if (this.distTo(u, b) > reach) {
        if (u.destFor !== b.id || !u.dest) {
          u.destFor = b.id;
          const spot = this.interactSpot(u, b, reach) || this.approachSpot(u, b);
          this.moveUnitTo(u, spot.x, spot.y);
        }
        this.stepMove(u, dt);
        return;
      }
      u.path = null; u.dest = null; u.destFor = null;
      u.working = true;
      u.facing = Math.atan2(b.y - u.y, b.x - u.x);
      u.carry.res = work.res;
      u.carry.amount += rate * dt;
      if (u.carry.amount >= cap) this.deliver(u, b);
      return;
    }

    if (u.carry.amount >= cap) { this.deliverIfClose(u, b, dt); return; }

    let node = this.entities.get(t.nodeId);
    if (!node || node.amount <= 0 || node.blockedUntil > this.time) {
      node = this.findWorkNode(b);
      if (!node) {
        u.working = false;
        if (u.carry.amount > 0) { this.deliverIfClose(u, b, dt); return; }
        this.idleNear(u, b, dt);
        return;
      }
      t.nodeId = node.id;
      u.destFor = null; u.path = null; u.dest = null;
    }

    const reach = u.radius + GATHER_REACH;
    if (this.distTo(u, node) > reach) {
      if (u.destFor !== node.id || !u.dest) {
        const spot = this.interactSpot(u, node, reach);
        if (!spot) { node.blockedUntil = this.time + 40; t.nodeId = null; return; }
        u.destFor = node.id;
        this.moveUnitTo(u, spot.x, spot.y);
      }
      if (this.stepMove(u, dt) && this.distTo(u, node) > reach + 0.35) {
        node.blockedUntil = this.time + 40;
        t.nodeId = null;
        u.destFor = null;
      }
      return;
    }

    u.path = null; u.dest = null; u.destFor = null;
    u.working = true;
    u.facing = Math.atan2(node.y - u.y, node.x - u.x);
    const amount = Math.min(rate * dt, node.amount, cap - u.carry.amount);
    node.amount -= amount;
    u.carry.res = node.res;
    u.carry.amount += amount;
    if (node.amount <= 0) { this.kill(node); t.nodeId = null; }
  }

  deliver(u, b) {
    const p = this.players[u.player];
    const res = u.carry.res;
    const amount = u.carry.amount;
    if (amount > 0 && res) {
      this.addRes(u.player, res, amount);
      if (u.player === this.humanPlayer) {
        this.effects.push({
          type: 'float', x: b.x, y: b.ty, t: 0, dur: 1.0,
          text: '+' + Math.round(amount), res,
        });
      }
      this.addXp(u, u.def.xpPerTrip || 0);
    }
    u.carry.amount = 0;
    u.destFor = null;
    u.path = null; u.dest = null;
    if (u.task.type === 'work') u.task.nodeId = null;
  }

  deliverIfClose(u, b, dt) {
    const reach = u.radius + DROPOFF_REACH;
    if (this.distTo(u, b) <= reach) { this.deliver(u, b); return; }
    if (u.destFor !== b.id || !u.dest) {
      u.destFor = b.id;
      const spot = this.interactSpot(u, b, reach) || this.approachSpot(u, b);
      this.moveUnitTo(u, spot.x, spot.y);
    }
    if (this.stepMove(u, dt) && this.distTo(u, b) > reach + 0.4) {
      // az epulet elerhetetlenne valt (korbeepult) — felszabaditjuk a dolgozot
      this.unemploy(u);
      this.setTask(u, { type: 'idle' });
    }
  }

  idleNear(u, b, dt) {
    const d = Math.hypot(u.x - b.x, u.y - b.y);
    if (d > b.size + 1.5) {
      if (!u.dest) {
        const spot = this.findFreeSpot(b.x + (Math.random() - 0.5) * 3, b.y + (Math.random() - 0.5) * 3, 1);
        this.moveUnitTo(u, spot.x, spot.y);
      }
      this.stepMove(u, dt);
    }
  }

  // Katona: ado beszedese a hazaktol, majd be a varoshazara
  taskTax(u, dt) {
    const t = u.task;
    u.scanTimer -= dt;
    if (u.scanTimer <= 0) {
      u.scanTimer = 0.7;
      const e = this.findEnemyNear(u.player, u.x, u.y, this.sightOf(u), false);
      if (e) { this.setTask(u, { type: 'attack', targetId: e.id }); return; }
    }

    if (u.carry.amount > 0) {
      const hall = this.townhallOf(u.player);
      if (!hall) { u.carry.amount = 0; this.setTask(u, { type: 'idle' }); return; }
      const reach = u.radius + DROPOFF_REACH;
      if (this.distTo(u, hall) > reach) {
        if (u.destFor !== hall.id || !u.dest) {
          u.destFor = hall.id;
          const spot = this.interactSpot(u, hall, reach) || this.approachSpot(u, hall);
          this.moveUnitTo(u, spot.x, spot.y);
        }
        this.stepMove(u, dt);
        return;
      }
      const p = this.players[u.player];
      this.addRes(u.player, 'gold', u.carry.amount);
      p.taxCollected += u.carry.amount;
      if (u.player === this.humanPlayer) {
        this.effects.push({
          type: 'float', x: hall.x, y: hall.ty, t: 0, dur: 1.2,
          text: '+' + Math.round(u.carry.amount) + ' adó', res: 'gold',
        });
      }
      this.addXp(u, u.def.xpPerTax || 0);
      u.carry.amount = 0;
      this.setTask(u, { type: 'idle' });
      return;
    }

    const house = this.entities.get(t.hid);
    if (!house || house.dead || house.tax < 1) { this.setTask(u, { type: 'idle' }); return; }
    const reach = u.radius + DROPOFF_REACH;
    if (this.distTo(u, house) > reach) {
      if (u.destFor !== house.id || !u.dest) {
        u.destFor = house.id;
        const spot = this.interactSpot(u, house, reach) || this.approachSpot(u, house);
        this.moveUnitTo(u, spot.x, spot.y);
      }
      this.stepMove(u, dt);
      return;
    }
    u.carry.res = 'gold';
    u.carry.amount = house.tax;
    house.tax = 0;
    house.taxClaimedBy = null;
    u.destFor = null; u.path = null; u.dest = null;
  }

  taskBuild(u, dt) {
    const b = this.entities.get(u.task.targetId);
    const needsWork = b && !b.dead && (!b.built || b.upgrading);
    if (needsWork) b.lastBuilder = this.time;

    if (!needsWork) {
      const next = this.buildings.find(
        (x) => x.player === u.player && (!x.built || x.upgrading) && Math.hypot(x.x - u.x, x.y - u.y) < 16
      );
      if (next) { this.setTask(u, { type: 'build', targetId: next.id }); return; }
      if (u.job && this.entities.get(u.job)) { this.setTask(u, { type: 'work', bid: u.job, nodeId: null }); return; }
      this.setTask(u, { type: 'idle' });
      return;
    }

    const reach = u.radius + BUILD_REACH;
    if (this.distTo(u, b) > reach) {
      if (u.destFor !== b.id || !u.dest) {
        u.destFor = b.id;
        const spot = this.interactSpot(u, b, reach) || this.approachSpot(u, b);
        this.moveUnitTo(u, spot.x, spot.y);
      }
      if (this.stepMove(u, dt) && this.distTo(u, b) > reach + 0.4) {
        if (b.player === this.humanPlayer && !b.warnedBlocked) {
          b.warnedBlocked = true;
          this.notify(`${b.def.name}: nem lehet megközelíteni!`, 'warn');
        }
        this.setTask(u, { type: 'idle' });
      }
      return;
    }
    u.path = null; u.dest = null; u.destFor = null;
    u.facing = Math.atan2(b.y - u.y, b.x - u.x);
    u.working = true;
    const rate = u.def.buildRate * (1 + LEVEL_GAIN.rate * (u.level - 1));

    if (!b.built) {
      b.progress += (dt * rate) / b.def.buildTime;
      b.hp = Math.max(b.hp, b.maxHp * (0.12 + 0.88 * Math.min(1, b.progress)));
      if (b.progress >= 1) this.finishBuilding(b, u);
    } else if (b.upgrading) {
      b.upgrading.progress += (dt * rate) / b.upgrading.time;
      if (b.upgrading.progress >= 1) this.finishUpgrade(b, u);
    }
  }

  finishBuilding(b, builder) {
    b.progress = 1;
    b.built = true;
    b.hp = b.maxHp;
    b.desiredWorkers = this.lvl(b).workers || 0;
    this.recomputeCaps();
    if (b.player === this.humanPlayer) this.notify(`${b.def.name} elkészült.`, 'good');
    if (builder) this.addXp(builder, 12);
    if (this.isRealBuilding(b) && !b.def.farmland) this.addVillageXp(b.player, 'build');
    for (const u of this.units) {
      if (u.task.type === 'build' && u.task.targetId === b.id && u.job) {
        this.setTask(u, { type: 'work', bid: u.job, nodeId: null });
      }
    }
  }

  finishUpgrade(b, builder) {
    b.level = b.upgrading.toLevel;
    b.upgrading = null;
    const lv = this.lvl(b);
    const ratio = b.hp / b.maxHp;
    b.maxHp = lv.hp || b.maxHp;
    b.hp = b.maxHp * Math.max(ratio, 0.6);
    if (lv.workers) b.desiredWorkers = lv.workers;
    this.recomputeCaps();
    if (builder) this.addXp(builder, 18);
    if (b.player === this.humanPlayer) {
      this.notify(`${b.def.name} ${b.level}. szintre fejlődött!`, 'good');
      this.effects.push({ type: 'levelup', x: b.x, y: b.y, t: 0, dur: 1.2 });
    }
  }

  taskAttack(u, dt) {
    const t = u.task;
    const target = this.entities.get(t.targetId);
    if (!target || target.dead || target.player === u.player || this.knockedOut(target)) {
      if (!u.def.civilian && u.type !== 'hero') {
        const e = this.findEnemyNear(u.player, u.x, u.y, u.def.los * 1.4, true);
        if (e) { t.targetId = e.id; u.path = null; u.dest = null; u.destFor = null; return; }
      }
      if (t.resume) {
        const r = t.resume;
        this.setTask(u, { type: 'attackMove' });
        this.moveUnitTo(u, r.x, r.y);
        return;
      }
      if (t.guard) {
        const g = t.guard;
        this.setTask(u, { type: 'move' });
        this.moveUnitTo(u, g.x, g.y);
        return;
      }
      this.setTask(u, { type: 'idle' });
      return;
    }
    const range = u.def.range + u.radius + (target.kind === 'unit' ? target.radius : 0);
    if (this.distTo(u, target) > range) {
      const moved = u.dest && target.kind === 'unit'
        ? Math.hypot(target.x - u.dest.x, target.y - u.dest.y) > 1.6 : false;
      if (u.destFor !== target.id || !u.dest || moved) {
        u.destFor = target.id;
        const spot = this.interactSpot(u, target, range) || this.approachSpot(u, target);
        this.moveUnitTo(u, spot.x, spot.y);
      }
      this.stepMove(u, dt);
      return;
    }
    u.path = null; u.dest = null; u.destFor = null;
    u.facing = Math.atan2(target.y - u.y, target.x - u.x);
    if (u.cooldown <= 0) {
      u.cooldown = u.def.rate;
      u.attackAnim = 0.25;
      if (u.def.projectile) this.fireProjectile(u, target, this.unitAtk(u), u);
      else this.damage(target, this.unitAtk(u), u.player, u);
    }
  }

  // ------------------------------------------------------------- mozgas

  interactSpot(u, e, reach) {
    const half = e.kind === 'building' ? e.size / 2 : (e.radius || 0.3);
    const maxR = Math.min(7, Math.ceil(reach + half + 1));
    const ex = Math.floor(e.x), ey = Math.floor(e.y);
    const probe = { x: 0, y: 0, radius: u.radius };
    let best = null, bestD = Infinity;
    for (let dy = -maxR; dy <= maxR; dy++) {
      for (let dx = -maxR; dx <= maxR; dx++) {
        const tx = ex + dx, ty = ey + dy;
        if (!this.isPassable(tx, ty)) continue;
        probe.x = tx + 0.5; probe.y = ty + 0.5;
        if (this.distTo(probe, e) > reach * 0.8) continue;
        const du = (probe.x - u.x) ** 2 + (probe.y - u.y) ** 2;
        if (du < bestD) { bestD = du; best = { x: probe.x, y: probe.y }; }
      }
    }
    return best;
  }

  approachSpot(u, e) {
    let x, y;
    if (e.kind === 'building') {
      const cx = Math.max(e.tx, Math.min(u.x, e.tx + e.size));
      const cy = Math.max(e.ty, Math.min(u.y, e.ty + e.size));
      const ang = Math.atan2(cy - e.y || (u.y - e.y), cx - e.x || (u.x - e.x));
      const r = e.size / 2 + 0.75;
      x = e.x + Math.cos(ang) * r; y = e.y + Math.sin(ang) * r;
    } else {
      const ang = Math.atan2(u.y - e.y, u.x - e.x);
      const r = (e.radius || 0.3) + u.radius + 0.4;
      x = e.x + Math.cos(ang) * r; y = e.y + Math.sin(ang) * r;
    }
    if (!this.isPassable(Math.floor(x), Math.floor(y))) {
      const alt = nearestPassable(this.nav, Math.floor(x), Math.floor(y), 5);
      if (alt) { x = alt.x + 0.5; y = alt.y + 0.5; }
    }
    return { x, y };
  }

  stepMove(u, dt) {
    if (!u.path || u.pathIdx >= u.path.length) {
      if (!u.dest) return true;
      const d = Math.hypot(u.dest.x - u.x, u.dest.y - u.y);
      if (d < 0.3) { u.dest = null; return true; }
      this.moveUnitTo(u, u.dest.x, u.dest.y);
      if (!u.path) return !u.dest;
    }
    const wp = u.path[u.pathIdx];
    const dx = wp.x - u.x, dy = wp.y - u.y;
    const d = Math.hypot(dx, dy);
    const step = this.unitSpeed(u) * dt;
    if (d <= Math.max(step, 0.12)) {
      u.pathIdx++;
      if (u.pathIdx >= u.path.length) {
        u.x = wp.x; u.y = wp.y;
        u.path = null; u.dest = null;
        return true;
      }
    } else {
      const nx = u.x + (dx / d) * step;
      const ny = u.y + (dy / d) * step;
      if (this.isPassable(Math.floor(nx), Math.floor(ny))) {
        u.x = nx; u.y = ny;
      } else if (this.isPassable(Math.floor(nx), Math.floor(u.y))) {
        u.x = nx;
      } else if (this.isPassable(Math.floor(u.x), Math.floor(ny))) {
        u.y = ny;
      } else {
        u.x += (Math.floor(u.x) + 0.5 - u.x) * Math.min(1, dt * 5);
        u.y += (Math.floor(u.y) + 0.5 - u.y) * Math.min(1, dt * 5);
      }
      u.facing = Math.atan2(dy, dx);
    }

    const moved = Math.hypot(u.x - u.lastX, u.y - u.lastY);
    u.lastX = u.x; u.lastY = u.y;
    if (moved < this.unitSpeed(u) * dt * 0.3) u.stuck += dt;
    else u.stuck = Math.max(0, u.stuck - dt * 2);
    if (u.stuck > 1.0) {
      u.stuck = 0;
      if (u.dest) {
        const spot = nearestPassable(this.nav, Math.floor(u.dest.x), Math.floor(u.dest.y), 5);
        if (spot) this.moveUnitTo(u, spot.x + 0.5, spot.y + 0.5);
        else { u.path = null; u.dest = null; return true; }
      } else return true;
    }
    return false;
  }

  resolveCollisions() {
    for (const u of this.units) {
      if (u.inside) continue;
      for (const o of this.queryUnits(u.x, u.y, 1.0)) {
        if (o === u) continue;
        let dx = o.x - u.x, dy = o.y - u.y;
        let d = Math.hypot(dx, dy);
        const min = u.radius + o.radius;
        if (d >= min) continue;
        if (d < 1e-4) { dx = 0.01; dy = 0.01; d = 0.0141; }
        const push = (min - d) * 0.5;
        const px = (dx / d) * push, py = (dy / d) * push;
        if (this.isPassable(Math.floor(o.x + px), Math.floor(o.y + py))) { o.x += px; o.y += py; }
        if (this.isPassable(Math.floor(u.x - px), Math.floor(u.y - py))) { u.x -= px; u.y -= py; }
      }
      if (!this.isPassable(Math.floor(u.x), Math.floor(u.y))) {
        const spot = nearestPassable(this.nav, Math.floor(u.x), Math.floor(u.y), 6);
        if (spot) { u.x = spot.x + 0.5; u.y = spot.y + 0.5; }
      }
    }
  }

  // ------------------------------------------------------------- harc

  fireProjectile(from, target, dmg, attacker) {
    const d = Math.hypot(target.x - from.x, target.y - from.y);
    this.projectiles.push({
      x: from.x, y: from.y, sx: from.x, sy: from.y,
      targetId: target.id, tx: target.x, ty: target.y,
      t: 0, dur: Math.max(0.15, d / 16), dmg, player: from.player,
      attackerId: attacker ? attacker.id : null,
    });
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt;
      const target = this.entities.get(p.targetId);
      if (target && !target.dead) { p.tx = target.x; p.ty = target.y; }
      const k = Math.min(1, p.t / p.dur);
      p.x = p.sx + (p.tx - p.sx) * k;
      p.y = p.sy + (p.ty - p.sy) * k;
      if (k >= 1) {
        if (target && !target.dead) {
          this.damage(target, p.dmg, p.player, p.attackerId ? this.entities.get(p.attackerId) : null);
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  // Kinek a falujat futtatjuk mi? A sajatunkat, es (teszteknel) a gepit.
  weRun(id) {
    return id === this.humanPlayer || this.ai.some((a) => a.id === id);
  }

  damage(target, amount, byPlayer, attacker) {
    if (!target || target.dead) return;
    // Masik jatekos faluja csak eleven rajtautes kozben sebezheto.
    if (target.remote && (!this.raid || this.raid.slot !== target.player)) return;
    // A Varoshaza sosem dol le: kiutheto, de nem vesz el. Igy egyetlen
    // rajtautes nem torolheti valakinek az egesz falujat.
    if (target.remote && target.type === 'townhall') {
      const armor0 = (target.def && target.def.armor) || 0;
      target.hp = Math.max(1, target.hp - Math.max(1, amount - armor0));
      target.hurtTimer = 0.18;
      return;
    }
    const armor = (target.def && target.def.armor) || 0;
    const dmg = Math.max(1, amount - armor);
    target.hp -= dmg;
    target.hurtTimer = 0.18;
    if (target.player === this.humanPlayer) this.warnAttack(target);
    if (target.kind === 'unit' && target.task.type === 'idle' && !target.def.civilian) {
      const e = this.findEnemyNear(target.player, target.x, target.y, target.def.los * 1.6, false);
      if (e) this.setTask(target, { type: 'attack', targetId: e.id, guard: { x: target.x, y: target.y } });
    }
    if (target.hp <= 0) {
      if (byPlayer !== undefined) this.players[byPlayer].kills++;
      if (attacker && attacker.kind === 'unit' && target.kind === 'unit') {
        this.addXp(attacker, attacker.def.xpPerKill || 15);
      }
      this.kill(target);
    }
  }

  warnAttack(target) {
    if (this.time - (this.lastWarn || -99) < 12) return;
    this.lastWarn = this.time;
    this.notify('Támadás alatt állunk!', 'bad');
    this.attackAlert = { x: target.x, y: target.y, t: this.time };
  }

  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt;
      if (e.t >= e.dur) this.effects.splice(i, 1);
    }
  }

  checkVictory() {
    for (const p of this.players) {
      if (p.defeated) continue;
      if (!p.settled) continue;   // ures telek — nem legyozott jatekos
      const hall = this.buildingsOf(p.id, 'townhall').length > 0;
      const hero = !!p.heroId || p.heroRespawnAt > 0;
      if (!hall && !hero) p.defeated = true;
    }
    if (this.status !== 'playing') return;
    const alive = this.players.filter((p) => !p.defeated);
    if (this.players[this.humanPlayer].defeated) this.status = 'lost';
    else if (this.playerCount > 1 && alive.length === 1) this.status = 'won';
  }

  // ----------------------------------------------------------- UI adatok
  //
  // FONTOS: itt mindenhol `this.humanPlayer` all, sosem 0. Regen 0 volt
  // bedrotozva, es amint egy regioban ket falu lett, a masodik jatekos a
  // ELSO falujanak keszletet, szintjet es hoset latta a sajatja helyett.

  describeTask(u) {
    switch (u.task.type) {
      case 'idle': return 'Tétlen';
      case 'sleep': return 'Alszik';
      case 'move': return 'Úton van';
      case 'attackMove': return 'Támadó menet';
      case 'gather': return 'Termel';
      case 'work': {
        const b = this.entities.get(u.task.bid);
        return b ? `Dolgozik — ${b.def.name}` : 'Dolgozik';
      }
      case 'build': return 'Épít';
      case 'attack': return 'Harcol';
      case 'tax': return u.carry.amount > 0 ? 'Adót szállít' : 'Adóért megy';
      case 'harvest': return 'Arat';
      case 'terraform': return TERRAFORM[u.task.action].name;
      default: return u.task.type;
    }
  }

  // A jatekos kovetkezo teendoje — a cel-panelhez
  currentObjective() {
    const p = this.players[this.humanPlayer];
    const hall = this.townhallOf(this.humanPlayer);
    if (!hall) {
      const b = this.buildingsOf(this.humanPlayer, 'townhall')[0];
      if (b) return { title: 'Építsd fel a Városházát', hint: 'A Hős építi — várd meg, míg elkészül.' };
      return {
        title: 'Alapítsd meg a királyságot',
        hint: 'Helyezd le a Városházát (ingyenes) — ez jelöli ki a település helyét. Nyomd meg a V gombot!',
      };
    }
    if (this.buildingsOf(this.humanPlayer, 'house').filter((b) => b.built).length === 0) {
      return { title: 'Építs Házat', hint: 'A házakban nőnek fel a lakosok, és ott termelődik az adó.' };
    }
    if (p.starving) {
      return {
        title: 'Éhínség!',
        hint: 'Elfogyott az élelem, a lakosok halnak. Építs Vadászházat vagy Farmot, és állíts oda több embert!',
      };
    }
    const cap = this.storageCap(this.humanPlayer);
    const full = RESOURCE_KINDS.filter((r) => p.res[r] >= cap * 0.95);
    if (full.length && this.buildingsOf(this.humanPlayer, 'storehouse').length === 0) {
      return { title: 'Építs Raktárt', hint: `Megtelt a készleted (${cap} a felső határ). A Raktár jóval többet tárol.` };
    }
    const workplaces = this.buildings.filter((b) => b.player === this.humanPlayer && b.built && b.def.work);
    if (!workplaces.length) {
      return { title: 'Építs termelő épületet', hint: 'Fakitermelő, Kőbánya vagy Vadászház — a lakosok csak ezekben dolgoznak.' };
    }
    if (p.soldiers === 0) {
      return { title: 'Képezz katonát', hint: 'A Városházán. A katona adót szed a házaktól és védi a várost.' };
    }
    const idle = this.units.filter((u) => u.player === this.humanPlayer && u.type === 'citizen' && !u.job).length;
    if (idle > 0) {
      return {
        title: `${idle} lakos munka nélkül`,
        hint: 'Építs több termelő épületet, vagy fejleszd a meglévőket — a Házra kattintva is beállíthatod, hol dolgozzanak.',
      };
    }
    if (hall && hall.level < 3) {
      return {
        title: `Fejleszd a Városházát (${hall.level}. szint)`,
        hint: 'Magasabb szint: több katona, erősebb egységek. A többi épület fejlesztése is több munkahelyet ad.',
      };
    }
    if (this.peaceful) {
      return { title: 'Építsd naggyá a királyságot', hint: 'Nyugodtan fejlődhetsz — az ellenfél nem támad. Ha akarod, megtámadhatod a Vörös Horda Városházát.' };
    }
    return { title: 'Zúzd le a Vörös Hordát', hint: 'Pusztítsd el az ellenséges Városházát a győzelemhez.' };
  }

  getUiState() {
    const p = this.players[this.humanPlayer];
    const sel = [...this.selection].map((id) => this.entities.get(id)).filter(Boolean);
    const hero = this.heroOf(this.humanPlayer);
    const idleCitizens = this.units.filter(
      (u) => u.player === this.humanPlayer && u.type === 'citizen' && !u.job && u.task.type !== 'sleep'
    ).length;
    const taxWaiting = this.buildings
      .filter((b) => b.player === this.humanPlayer && b.type === 'house' && b.built)
      .reduce((a, b) => a + b.tax, 0);

    return {
      res: { ...p.res },
      storage: this.storageCap(this.humanPlayer),
      citizens: p.citizens, citizenCap: p.citizenCap,
      soldiers: p.soldiers, soldierCap: p.soldierCap,
      time: this.time,
      day: this.dayNumber(),
      phase: this.dayPhase(),
      dayProgress: this.dayProgress(),
      clock: clockAt(this.dayProgress()).text,   // a nap allasa: "09:19"
      night: +this.nightLevel().toFixed(2),
      status: this.status,
      speed: this.speed,
      paused: this.paused,
      idleCitizens,
      taxWaiting: Math.floor(taxWaiting),
      village: (() => {
        const p = this.players[this.humanPlayer];
        const base = VILLAGE_XP[p.level - 1];
        const next = p.level < VILLAGE_MAX ? VILLAGE_XP[p.level] : base;
        return {
          level: p.level,
          xp: Math.floor(p.xp - base),
          need: Math.max(1, Math.floor(next - base)),
          pct: p.level >= VILLAGE_MAX ? 1 : (p.xp - base) / Math.max(1, next - base),
          max: p.level >= VILLAGE_MAX,
          nextUnlock: nextFieldUnlock(p.level),
        };
      })(),
      fields: (() => {
        const all = this.buildings.filter((b) => b.player === this.humanPlayer && b.def.farmland);
        const list = all.filter((b) => b.built);
        return {
          cap: fieldCap(this.players[this.humanPlayer].level),
          used: all.length,
          total: list.length,
          empty: list.filter((b) => !b.crop).length,
          ready: list.filter((b) => b.crop && b.growth >= 1).length,
        };
      })(),
      starving: !!p.starving,
      foodUse: +(p.citizens * FOOD_PER_CITIZEN * 60).toFixed(1),
      hasTownhall: !!this.townhallOf(this.humanPlayer),
      hallLevel: (this.townhallOf(this.humanPlayer) || {}).level || 0,
      sleeping: this.units.filter((u) => u.player === this.humanPlayer && u.task.type === 'sleep').length,
      peaceful: this.peaceful,
      mapSize: this.size,
      objective: this.currentObjective(),
      hero: hero
        ? {
            id: hero.id, level: hero.level, xp: hero.xp,
            hp: Math.ceil(hero.hp), maxHp: Math.ceil(hero.maxHp),
            task: this.describeTask(hero), alive: true,
          }
        : { alive: false, respawnIn: p.heroRespawnAt ? Math.max(0, Math.ceil(p.heroRespawnAt - this.time)) : null },
      groups: [1, 2, 3, 4, 5, 6].map((n) => {
        const set = this.groups.get(n);
        if (!set) return null;
        const units = [...set].map((id) => this.entities.get(id)).filter(Boolean);
        if (!units.length) return null;
        return { n, count: units.length, icon: units[0].def.icon, type: units[0].type };
      }),
      notifications: this.notifications.slice(-3).map((n) => ({ ...n })),
      score: { kills: p.kills, losses: p.losses, gathered: { ...p.gathered }, tax: Math.round(p.taxCollected) },
      selection: sel.map((e) => this.describeEntity(e)),
    };
  }

  // A sajat hosod a JATEKOS neven fut — ő te vagy a pályán.
  nameOf(e) {
    // Minden hos a JATEKOSA neven fut — a sajatod a tieden, a szomszede az
    // ovén. Igy a kartyan sosem all ott a semmitmondo "Hos".
    if (e.kind === 'unit' && e.type === 'hero') {
      if (e.player === this.humanPlayer && this.playerName) return this.playerName;
      const owner = this.players[e.player] && this.players[e.player].owner;
      if (owner) return owner;
    }
    return e.def.name || e.def.label;
  }

  describeEntity(e) {
    const base = {
      id: e.id, kind: e.kind, type: e.type,
      name: this.nameOf(e), icon: e.def.icon || null,
      mine: e.player === this.humanPlayer,   // a te egyseged/epuleted-e
      owner: e.player === this.humanPlayer
        ? null
        : (this.players[e.player] && this.players[e.player].owner) || null,
      hp: Math.ceil(e.hp || 0), maxHp: Math.ceil(e.maxHp || 0), player: e.player,
    };
    if (e.kind === 'unit') {
      return {
        ...base,
        level: e.level, xp: e.xp,
        task: this.describeTask(e),
        canBuild: !!e.def.buildRate,
        terraformer: !!e.def.terraformer,
        carry: e.carry.amount > 0
          ? { res: e.carry.res, amount: Math.floor(e.carry.amount), cap: e.def.capacity || 0 } : null,
        job: e.job ? (this.entities.get(e.job)?.def.name || null) : null,
        desc: e.def.desc,
      };
    }
    if (e.kind === 'node') {
      return {
        ...base, name: e.def.label, kind: 'node',
        amount: Math.ceil(e.amount), maxAmount: e.maxAmount, res: e.res,
      };
    }
    const lv = this.lvl(e);
    const nextLv = e.def.levels[e.level];
    return {
      ...base,
      level: e.level, maxLevel: e.def.levels.length,
      built: e.built, progress: e.progress,
      upgrading: e.upgrading ? { toLevel: e.upgrading.toLevel, pct: Math.min(1, e.upgrading.progress) } : null,
      upgradeCost: nextLv ? nextLv.cost : null,
      workers: e.def.work ? e.workers.length : null,
      maxWorkers: e.def.work ? lv.workers : null,
      desiredWorkers: e.def.work ? e.desiredWorkers : null,
      trains: lv.trains || null,
      queue: e.queue.map((q) => ({ type: q.type, pct: 1 - q.timeLeft / q.total })),
      job: e.type === 'house' ? e.job : null,
      tax: e.type === 'house' ? Math.floor(e.tax) : null,
      taxCap: e.type === 'house' ? lv.taxCap : null,
      houseCitizens: e.type === 'house' ? this.units.filter((u) => u.home === e.id).length : null,
      residents: e.type === 'house'
        ? this.units.filter((u) => u.home === e.id).map((u) => {
            const b2 = u.job ? this.entities.get(u.job) : null;
            const h = u.happiness ?? 0.5;
            const mood = moodOf(h);
            const missing = NEEDS.filter((n) => !(u.needs && u.needs[n.key]));
            return {
              id: u.id,
              level: u.level,
              job: b2 ? b2.def.name : null,
              jobType: b2 ? b2.type : null,
              jobIcon: b2 ? b2.def.icon : null,
              jobPref: u.jobPref || null,
              happiness: h,
              mood: mood.icon,
              moodLabel: mood.label,
              needs: NEEDS.map((n) => ({ ...n, ok: !!(u.needs && u.needs[n.key]) })),
              wish: missing.length ? missing[0].wish : 'Mindene megvan — boldog!',
            };
          })
        : null,
      happiness: e.type === 'house' ? this.houseHappiness(e) : null,
      houseJobs: e.type === 'house'
        ? this.units.filter((u) => u.home === e.id).map((u) => {
            const b = u.job ? this.entities.get(u.job) : null;
            return b ? b.type : null;
          })
        : null,
      houseCitizenCap: e.type === 'house' ? lv.citizens : null,
      noFood: !!e.noFood,
      warning: e.warning || e.craftWarning,
      farmland: !!e.def.farmland,
      crop: e.crop,
      cropName: e.crop ? CROPS[e.crop].name : null,
      cropIcon: e.crop ? CROPS[e.crop].icon : null,
      growth: e.crop ? e.growth : 0,
      ready: !!(e.crop && e.growth >= 1),
      recipes: e.def.recipes || null,
      slots: e.def.recipes ? e.slots : null,
      maxSlots: CRAFT_SLOTS_MAX,
      craftQueue: e.def.recipes
        ? e.craftQueue.map((it) => {
            const r = e.def.recipes.find((x) => x.key === it.key);
            return {
              key: it.key, name: r ? r.name : it.key, icon: r ? r.icon : '?',
              out: r ? r.out : null, amount: r ? r.amount : 0,
              pct: Math.min(1, it.progress || 0), paid: !!it.paid,
            };
          })
        : null,
      popBlocked: e.popBlocked,
      desc: e.def.desc,
      stats: lv,
    };
  }
}
