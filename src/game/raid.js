// A régió falvai és a rajtaütés.
//
// Miért így: a faludat mindig a SAJÁT géped futtatja — ezt nem adjuk fel a
// harc kedvéért sem. Ehelyett a régió MIND AZ ÖT faluja betöltődik a te
// világodba: a szomszédok legutóbbi mentéséből felépítjük az ő sarkukat, és
// időnként frissítjük. Így egyben látod az egész régiót.
//
// Támadni a Rajtaütés gombbal lehet. Olyankor az adott falut befagyasztjuk
// (nem frissül), a lakosok elbújnak, és a csata nálad zajlik le valós időben.
// A végén az eredmény megy a szerverre:
//
//   * ha a védő éppen bent van, azonnal megkapja, és a saját világában
//     vezeti át a károkat,
//   * ha nincs bent, a szerver a tárolt mentésén vezeti át.
//
// Így senki nem veszi át senki faluját, mégis lehet egymás ellen harcolni.

import { UNITS } from './constants.js';

export const RAID = {
  duration: 180,        // masodperc: ennyi ideig tart egy rajtautes
  lootShare: 0.25,      // a rombolas aranyaban ennyit lehet elvinni a keszletbol
  stageDist: 8,         // ennyi mezovel a falu elott gyulekezik a sereg
  shield: 15 * 60,      // a megtamadott falu ennyi ideig vedett (masodperc)
  cooldown: 3 * 60,     // ket rajtautes kozott ennyit kell varni
};

// Kik indulnak harcba: a katonai egysegek, es a hos.
export function raidForce(g, withHero = true) {
  return g.units.filter((u) => {
    if (u.player !== g.humanPlayer || u.dead || u.inside) return false;
    if (u.type === 'hero') return withHero;
    return !u.def.civilian && (u.def.atk || 0) > 0;
  });
}

// ------------------------------------------------------- falvak betoltese

// Egy szomszed faluja bekerul a te vilagodba. A sajat dolgaidhoz nem nyulunk,
// es a terephez sem: az ugyanabbol a vilagmagbol amugy is egyforma.
export function loadVillage(g, snap, slot, { hideCivilians = false } = {}) {
  if (!snap || !snap.buildings) return null;
  clearVillage(g, slot);

  const made = { buildings: [], units: [] };

  for (const b of snap.buildings) {
    if (b.p !== slot) continue;
    const e = g.createBuilding(b.t, slot, b.x, b.y, true);
    if (!e) continue;
    e.snapId = b.i;
    e.level = b.lv;
    e.built = !!b.ok;
    e.progress = b.pr;
    const lv = e.def.levels[Math.max(0, e.level - 1)];
    if (lv && lv.hp) e.maxHp = lv.hp;
    e.hp = Math.min(e.maxHp, b.hp || e.maxHp);
    e.crop = b.cr;
    e.growth = b.gr;
    e.plantedAt = b.pa || 0;
    e.tax = b.tax;
    e.rot = b.r || 0;
    e.remote = true;                 // masik jatekos faluja, nem mi futtatjuk
    made.buildings.push(e);
  }

  for (const u of snap.units || []) {
    if (u.p !== slot) continue;
    const def = UNITS[u.t];
    if (!def) continue;
    if (hideCivilians && (def.civilian || u.t === 'citizen')) continue;
    const e = g.createUnit(u.t, slot, u.x, u.y);
    if (!e) continue;
    e.snapId = u.i;
    e.level = u.lv;
    e.maxHp = g.unitMaxHp(e);
    e.hp = Math.min(e.maxHp, u.hp || e.maxHp);
    e.facing = u.f || 0;
    e.remote = true;
    e.guard = { x: u.x, y: u.y };
    made.units.push(e);
  }

  // a szomszed keszlete — ebbol lehet zsakmanyolni
  const p = snap.players && snap.players.find((x) => x.id === slot);
  if (p) {
    Object.assign(g.players[slot].res, p.res);
    g.players[slot].level = p.level || 1;
    g.players[slot].citizens = p.citizens || 0;
  }

  g.recomputeCaps();
  return made;
}

// Egy falu eltavolitasa a palyarol (frissites vagy rajtautes vege elott).
export function clearVillage(g, slot) {
  if (slot === g.humanPlayer) return;          // a sajatodhoz sosem nyulunk
  for (const b of g.buildings.slice()) if (b.player === slot) g.kill(b, true);
  for (const u of g.units.slice()) if (u.player === slot) g.kill(u, true);
}

// A regio osszes szomszedja egyszerre.
export function loadNeighbours(g, villages) {
  let n = 0;
  for (const v of villages || []) {
    if (v.slot === g.humanPlayer || !v.snap) continue;
    if (g.raid && g.raid.slot === v.slot) continue;   // rajtautes alatt nem nyulunk hozza
    if (loadVillage(g, v.snap, v.slot)) {
      n++;
      // a falu gazdaja — enelkul a kijeloles-kartya csak annyit tudna mondani,
      // hogy "nem a tied"
      if (g.players[v.slot]) g.players[v.slot].owner = v.owner || null;
    }
  }
  g.recomputeCaps();
  return n;
}

// ------------------------------------------------------------- rajtautes

// Elinditja a rajtautest a mar betoltott (vagy frissen kapott) falu ellen.
export function startRaid(g, snap, slot, owner) {
  if (g.raid) return { error: 'busy' };
  const force = raidForce(g);
  if (!force.length) return { error: 'noArmy' };

  // frissen toltjuk be, a lakosok nelkul — ok elbujnak a rajtautes ideje alatt
  const made = loadVillage(g, snap, slot, { hideCivilians: true });
  if (!made || !made.buildings.length) return { error: 'nothingThere' };

  const before = villageValue(snap, slot);
  const hall = made.buildings.find((b) => b.type === 'townhall') || made.buildings[0];
  const from = g.starts[g.humanPlayer];
  const dx = from.x - hall.x, dy = from.y - hall.y;
  const len = Math.hypot(dx, dy) || 1;
  const sx = hall.x + (dx / len) * RAID.stageDist;
  const sy = hall.y + (dy / len) * RAID.stageDist;

  // a sereg megerkezik a falu szele ele...
  force.forEach((u, i) => {
    const spot = g.findFreeSpot(sx + (i % 4) - 1.5, sy + Math.floor(i / 4) * 1.2, 5);
    u.x = spot.x;
    u.y = spot.y;
    u.lastX = spot.x; u.lastY = spot.y;
    u.path = null; u.dest = null; u.destFor = null;
    u.raider = true;
  });
  // ...es tamado menetben indul a varoshaza fele
  g.commandMove(force.map((u) => u.id), hall.x, hall.y, true);

  g.raid = {
    slot, owner,
    startedAt: g.time,
    endsAt: g.time + RAID.duration,
    before,
    destroyed: [],
    home: { x: from.x + 0.5, y: from.y + 0.5 },
    force: force.map((u) => u.id),
    over: false,
  };
  g.notify(`Rajtaütés indul: ${owner} faluja!`, 'warn');
  return { ok: true, raid: g.raid };
}

// A falu "erteke": ebbol szamoljuk, hany szazalekot romboltal le.
function villageValue(snap, slot) {
  let total = 0;
  const list = [];
  for (const b of snap.buildings || []) {
    if (b.p !== slot) continue;
    const w = weightOf(b.t);
    total += w;
    list.push({ id: b.i, type: b.t, w });
  }
  return { total: total || 1, list };
}

function weightOf(type) {
  if (type === 'townhall') return 6;
  if (type === 'fence' || type === 'field') return 0.4;
  if (type === 'house' || type === 'storehouse' || type === 'tower') return 3;
  return 2;
}

// Minden kepkockan fut: figyeli, mikor er veget a rajtautes.
export function updateRaid(g) {
  const r = g.raid;
  if (!r || r.over) return null;

  // A kiutott Varoshaza allva marad, de romnak szamit.
  const alive = new Set();
  for (const b of g.buildings) {
    if (b.player !== r.slot) continue;
    if (b.type === 'townhall' && b.hp <= 1) continue;
    alive.add(b.snapId);
  }
  r.destroyed = r.before.list.filter((b) => !alive.has(b.id)).map((b) => b.id);

  const raiders = r.force.map((id) => g.entities.get(id)).filter((u) => u && !u.dead);
  if (alive.size === 0) return finishRaid(g, 'cleared');
  if (!raiders.length) return finishRaid(g, 'wiped');
  if (g.time >= r.endsAt) return finishRaid(g, 'timeout');
  return null;
}

export function finishRaid(g, reason = 'ended') {
  const r = g.raid;
  if (!r || r.over) return null;
  r.over = true;

  const done = new Set(r.destroyed);
  let ruined = 0;
  for (const b of r.before.list) if (done.has(b.id)) ruined += b.w;
  const destruction = Math.max(0, Math.min(1, ruined / r.before.total));

  // zsakmany: a rombolas aranyaban, a vedo keszletebol
  const loot = {};
  const theirs = g.players[r.slot].res;
  for (const k in theirs) {
    if (k.endsWith('Seed')) continue;               // vetomagot nem viszunk el
    const take = Math.floor(theirs[k] * destruction * RAID.lootShare);
    if (take > 0) loot[k] = take;
  }

  // a tulelo sereg hazater
  const survivors = [];
  for (const id of r.force) {
    const u = g.entities.get(id);
    if (!u || u.dead) continue;
    survivors.push(id);
    u.raider = false;
    const spot = g.findFreeSpot(r.home.x, r.home.y, 6);
    u.x = spot.x;
    u.y = spot.y;
    u.path = null; u.dest = null; u.destFor = null;
    g.setTask(u, { type: 'idle' });
  }

  const report = {
    slot: r.slot,
    owner: r.owner,
    reason,
    destruction: Math.round(destruction * 100),
    destroyed: r.destroyed,
    loot,
    lost: r.force.length - survivors.length,
    sent: r.force.length,
    at: Date.now(),
  };

  clearVillage(g, r.slot);
  for (const k in loot) g.addRes(g.humanPlayer, k, loot[k]);
  g.lastRaid = report;
  g.raid = null;
  g.raidCooldownUntil = g.time + RAID.cooldown;

  g.notify(
    destruction >= 99
      ? `${r.owner} faluja romokban — 100%!`
      : `Rajtaütés vége: ${report.destruction}% rombolás.`,
    destruction > 0.3 ? 'good' : 'warn',
  );
  return report;
}

// ------------------------------------------------------------ a vedo oldala

// A te faludat érte támadás, és épp bent vagy: a károkat itt vezetjük át.
export function applyRaidDamage(g, report) {
  if (!report) return 0;
  const gone = new Set(report.destroyed || []);
  let lost = 0;
  for (const b of g.buildings.slice()) {
    if (b.player !== g.humanPlayer) continue;
    if (!gone.has(b.snapId) && !gone.has(b.id)) continue;
    // A Varoshazad nem dol le, csak megrongalodik — abbol ujra fel tudsz allni.
    if (b.type === 'townhall') { b.hp = Math.max(1, Math.round(b.maxHp * 0.1)); continue; }
    g.kill(b);
    lost++;
  }
  const res = g.players[g.humanPlayer].res;
  for (const k in report.loot || {}) res[k] = Math.max(0, res[k] - report.loot[k]);
  g.notify(`${report.by || 'Valaki'} rajtaütött a faludon: ${report.destruction}% rombolás.`, 'bad');
  return lost;
}
