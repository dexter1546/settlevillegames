// Settleville — jatekszerver.
//
// FONTOS ALAPELV: a faludat MINDIG te futtatod, senki mas.
// A szerver nem veszi at, nem szimulalja es nem irja felul — csak taroljuk a
// falud legutobbi kepet, hogy masok megnezhessek. Igy ha barki kilep vagy
// megszakad a kapcsolata, a te epuleteid akkor is a tieid maradnak.
//
// A szerver dolga ennyi:
//  * MENETEK (session): egy menet legfeljebb 5 falu kozos vilaga (kozos mag,
//    igy mindenkinel ugyanaz a terep, es mindenkinek megvan a sajat sarka),
//  * a falvak kepenek tarolasa (memoriaban vagy MySQL-ben),
//  * LATOGATAS: barmelyik menet barmelyik falujat meg lehet nezni — de csak
//    nezni. A latogato semmit nem valtoztathat.
//
// Inditas:  npm run server     (alapertelmezetten a 8787-es porton)

import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { openStore, MAX_PLAYERS, cleanRes } from './store.mjs';

// ------------------------------------------------------- beallitasok (.env)

const here = dirname(fileURLToPath(import.meta.url));
loadEnv(join(here, '.env'));

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

const PORT = Number(process.env.PORT || 8787);
const SAVE_EVERY = 5_000;                      // a falu adatlapjat ennyinel surubben nem irjuk
const FULL_SAVE_EVERY = 10_000;                // a teljes jatekallapotot ennyinel surubben nem
const KEEP_VILLAGE = 30 * 24 * 60 * 60 * 1000; // ennyi ideig orizzuk az elhagyott falut
const SHIELD_MS = 15 * 60 * 1000;              // rajtautes utan ennyi ideig vedett a falu
const RAID_COOLDOWN = 3 * 60 * 1000;           // ket sajat rajtautes kozott ennyi
const RAID_MAX = 4 * 60 * 1000;                // ennyi ido utan a foglalas elavul

const store = await openStore();

const sessions = new Map();   // kod -> elo menet (a slotokkal egyutt)
const clients = new Map();    // id -> kliens
let nextClientId = 1;

// Kozos chat: mindenki latja, aki be van lepve. A regio-chatet a menet
// jatekosai kapjak. Az utolso par uzenetet megorizzuk, hogy aki most erkezik,
// lassa, mirol van szo.
const CHAT_KEEP = 60;
const globalChat = [];
let nextChatId = 1;

function chatLine(client, text, channel, session) {
  return {
    id: nextChatId++,
    from: client.name,
    slot: client.slot,
    channel: channel,
    session: session || null,
    text: String(text || '').slice(0, 300),
    at: Date.now(),
  };
}

// Minden elkuldott sor az adatbazisba is bekerul, hogy a kesobb erkezok
// lassak, mirol volt szo — es hogy egy szerver-ujrainditas se torolje.
function keepChat(line) {
  if (!line.session) {
    globalChat.push(line);
    if (globalChat.length > CHAT_KEEP) globalChat.splice(0, globalChat.length - CHAT_KEEP);
  }
  if (store.addChat) {
    store.addChat(line).catch(function (e) {
      console.error('[tár] chat mentése nem sikerült:', e.message);
    });
  }
}

// Rendszeruzenet a regioba (belepes, tavozas). Ezt NEM mentjuk: par perc
// mulva mar csak zaj lenne az elozmenyek kozott.
function systemLine(text, session) {
  return {
    id: nextChatId++,
    from: null, slot: -1, channel: 'region', session: session || null,
    system: true, text: String(text).slice(0, 300), at: Date.now(),
  };
}

// az adatbazisba iras ritkitasahoz
const lastSave = new Map();   // "kod:slot" -> a falu adatlapjanak utolso mentese
const lastFull = new Map();   // "kod:slot" -> a teljes jatekallapot utolso mentese

// korabbi menetek visszatoltese
for (const s of await store.listSessions()) {
  s.slots = Array.from({ length: MAX_PLAYERS }, () => null);
  sessions.set(s.id, s);
}
if (sessions.size) console.log(`[tár] ${sessions.size} korábbi menet visszatöltve.`);

// A kozos chat az adatbazisbol jon vissza — egy ujrainditas nem torli.
try {
  const past = await store.chatHistory(null, CHAT_KEEP);
  if (past && past.length) {
    globalChat.push(...past);
    nextChatId = Math.max(nextChatId, past[past.length - 1].id + 1);
    console.log(`[tár] ${past.length} korábbi chat-üzenet visszatöltve.`);
  }
} catch (e) {
  console.error('[tár] chat visszatöltése nem sikerült:', e.message);
}

// --------------------------------------------------------------- fiokok

const TOKEN_TTL = 30 * 24 * 60 * 60 * 1000;   // a belepesi jegy ennyi ideig el
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{2,23}$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const LANGS = ['en', 'hu'];   // az elso az alapertelmezett

// A jelszot sosem taroljuk nyersen: scrypt lenyomatot keszitunk egyedi soval.
function hashPassword(password, salt) {
  return new Promise(function (resolve, reject) {
    scrypt(password, salt, 64, function (err, key) {
      if (err) reject(err);
      else resolve(key.toString('hex'));
    });
  });
}

function samePassword(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  if (x.length !== y.length || x.length === 0) return false;
  return timingSafeEqual(x, y);
}

// Mit lehet elrontani a regisztracional. A hibauzenet kulcsot ad vissza, hogy
// a kliens a sajat nyelven tudja kiirni.
function checkCredentials(username, email, password, password2) {
  const name = String(username || '').trim();
  const mail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');
  if (!NAME_RE.test(name)) return { error: 'badName' };
  if (mail.length > 190 || !EMAIL_RE.test(mail)) return { error: 'badEmail' };
  if (pass.length < 6) return { error: 'shortPassword' };
  if (pass.length > 200) return { error: 'longPassword' };
  if (password2 != null && pass !== String(password2)) return { error: 'passwordMismatch' };
  return { name, mail, pass };
}

function cleanLang(lang) {
  return LANGS.includes(String(lang)) ? String(lang) : 'en';
}

function authPayload(user, token) {
  return {
    user: {
      name: user.username,
      email: user.email || '',
      lang: cleanLang(user.lang),
      since: user.createdAt,
    },
    token: token,
  };
}

// Egy fiokhoz EGY falu tartozik. Ha mar van valahol, oda tartozik, es masik
// regioban nem foglalhat telket — elobb el kell hagynia a meglevot.
function homeOf(username) {
  if (!username) return null;
  for (const s of sessions.values()) {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const v = s.villages[i];
      if (v && v.owner === username) {
        return { session: s.id, name: s.name, slot: i };
      }
    }
  }
  return null;
}

function sendHome(client) {
  if (!client.user) return;
  send(client.ws, 'home', { home: homeOf(client.user.username) });
}

// Belepett-e? Ami a jatekot valtoztatja, ahhoz fiok kell.
function requireUser(client) {
  if (client.user) return true;
  send(client.ws, 'error', { message: 'Ehhez be kell jelentkezned.' });
  return false;
}

// -------------------------------------------------------------- segedek

function code() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += abc[(Math.random() * abc.length) | 0];
  return s;
}

async function newSession(name, isPublic, founder) {
  let id = code();
  while (sessions.has(id)) id = code();
  const s = {
    id,
    name: String(name || (id + ' vidéke')).slice(0, 64),
    seed: (Math.random() * 1e9) | 0,
    createdAt: Date.now(),
    emptyAt: null,
    isPublic: isPublic !== false,      // nyilvanos regio: barki belephet
    founder: founder || null,
    slots: Array.from({ length: MAX_PLAYERS }, () => null),
    // A falvak megmaradnak akkor is, ha a gazdajuk kilep:
    villages: Array.from({ length: MAX_PLAYERS }, () => null),
  };
  sessions.set(id, s);
  // Ha az adatbazis eppen nem elerheto, a menet akkor is elindul —
  // a szerver memoriajaban el, csak az ujrainditast nem eli tul.
  try { await store.createSession(s); } catch (e) {
    console.error('[tár] menet mentése nem sikerült:', e.message);
  }
  return s;
}

function send(ws, type, data) {
  if (ws.readyState !== 1) return;
  ws.send(JSON.stringify(Object.assign({ type }, data)));
}

function broadcast(s, type, data, exceptId) {
  for (const c of s.slots) {
    if (!c || c.id === exceptId) continue;
    send(c.ws, type, data);
  }
}

// Egy regio telkei: ki a gazda, mekkora a falu, bent van-e eppen.
// Kik vannak fent EPPEN — fiok szinten. Korabban a telek `online` mezoje
// csak azt jelezte, ul-e valaki azon a telken: aki bejelentkezett, de meg a
// lobbyban volt, offline-nak latszott.
function onlineAccounts() {
  const out = new Set();
  for (const c of clients.values()) {
    if (c.user && c.user.username) out.add(c.user.username);
  }
  return out;
}

// A szomszedok panelja frissuljon akkor is, ha valaki csak be- vagy
// kilepett a fiokjaba, es nem a regioba.
function broadcastPresence(username) {
  if (!username) return;
  for (const s of sessions.values()) {
    let touches = false;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const v = s.villages[i];
      if (v && v.owner === username) { touches = true; break; }
    }
    if (touches) broadcast(s, 'lobby', lobbyOf(s));
  }
}

function plotsOf(s) {
  const up = onlineAccounts();
  return s.slots.map(function (c, i) {
    const v = s.villages[i];
    const owner = c ? c.name : (v ? v.owner : null);
    return {
      slot: i,
      online: !!(owner && up.has(owner)),   // fent van-e egyaltalan
      here: !!c,                            // ...es epp ebben a faluban ul-e
      owner: owner,
      level: v ? v.level : 0,
      citizens: v ? v.citizens || 0 : 0,
      seen: v ? v.at : 0,
      free: !c && !v,
      shielded: !!(v && v.shieldUntil && v.shieldUntil > Date.now()),
      shieldFor: v && v.shieldUntil ? Math.max(0, Math.round((v.shieldUntil - Date.now()) / 1000)) : 0,
      underRaid: !!(v && v.raidBy && Date.now() - v.raidAt < RAID_MAX),
    };
  });
}

function lobbyOf(s) {
  return {
    session: s.id,
    name: s.name,
    seed: s.seed,
    isPublic: s.isPublic,
    founder: s.founder,
    createdAt: s.createdAt,
    players: plotsOf(s),
  };
}

// Egy regio adatlapja belepes nelkul (a regiokezelo ezt mutatja)
function regionCard(s) {
  const plots = plotsOf(s);
  return {
    id: s.id,
    name: s.name,
    isPublic: s.isPublic,
    founder: s.founder,
    createdAt: s.createdAt,
    online: plots.filter(function (p) { return p.here; }).length,   // hanyan ulnek EPP itt
    villages: plots.filter(function (p) { return p.owner; }).length,
    free: plots.filter(function (p) { return p.free; }).length,
    max: MAX_PLAYERS,
    plots: plots,
  };
}

// A listaba csak a NYILVANOS regiok kerulnek be; a privatot kod nyitja.
function sessionList() {
  const out = [];
  for (const s of sessions.values()) {
    if (!s.isPublic) continue;
    out.push(regionCard(s));
  }
  return out
    .sort(function (a, b) { return b.online - a.online || b.createdAt - a.createdAt; })
    .slice(0, 40);
}

// Melyik telket kapja a jatekos.
//  * ha kert egy konkretat, azt — ha szabad, vagy amugy is az ove,
//  * kulonben a sajat regi faluja, ha van,
//  * vegul barmelyik ures telek.
function slotFor(s, name, wanted) {
  if (wanted != null && wanted >= 0 && wanted < MAX_PLAYERS) {
    const v = s.villages[wanted];
    const sitting = s.slots[wanted];
    // Ha UGYANAZ a fiok ul ott (regi lap, F5 utani maradek kapcsolat), az uj
    // belepes atveszi a helyet — kulonben nem tudnal visszajutni a faludba.
    if (sitting && sitting.name !== name) return -2;     // valaki mas ul ott
    if (v && v.owner !== name) return -3;                // mas falujahoz tartozik
    return wanted;
  }
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const v = s.villages[i];
    if (!s.slots[i] && v && v.owner === name) return i;
  }
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (!s.slots[i] && !s.villages[i]) return i;
  }
  return -1;   // minden telek foglalt vagy mas falujahoz tartozik
}

function leave(client) {
  const s = client.session && sessions.get(client.session);
  if (!s) return;
  if (s.slots[client.slot] === client) s.slots[client.slot] = null;
  client.session = null;
  client.slot = -1;
  broadcast(s, 'lobby', lobbyOf(s));
  if (!s.slots.some(Boolean)) {
    s.emptyAt = Date.now();
    if (store.touchEmpty) store.touchEmpty(s.id, s.emptyAt).catch(function () {});
  }
}


// ------------------------------------------------------- rajtautes-segedek

// Egy falu keszlete a pillanatkepbol (tartalek, ha a kulon tabla ures)
function resFromSnapshot(snap, slot) {
  if (!snap || !snap.players) return null;
  const p = snap.players.find(function (x) { return x.id === slot; }) || snap.players[slot];
  return p ? p.res || null : null;
}

// A vedo keszlete — elsosorban a kulon `resources` tablabol
function defenderRes(v) {
  if (v && v.res) return v.res;
  return resFromSnapshot(v && (v.save || v.snap), v ? v.slotIndex : 0) || {};
}

// A karokat atvezetjuk a tarolt mentesen (ha a vedo nincs bent)
function applyDamageToVillage(v, report) {
  const gone = new Set(report.destroyed || []);
  for (const key of ['save', 'snap']) {
    const snap = v[key];
    if (!snap || !snap.buildings) continue;
    snap.buildings = snap.buildings.filter(function (b) {
      // a Varoshaza megmarad, csak megrongalodva
      if (b.p === report.slot && gone.has(b.i) && b.t === 'townhall') {
        b.hp = Math.max(1, Math.round((b.hp || 100) * 0.1));
        return true;
      }
      return !(b.p === report.slot && gone.has(b.i));
    });
    if (snap.players) {
      const p = snap.players.find(function (x) { return x.id === report.slot; });
      if (p && p.res) {
        for (const k in report.loot) {
          p.res[k] = Math.max(0, (p.res[k] || 0) - report.loot[k]);
        }
      }
    }
  }
  v.at = Date.now();
}

function persistVillage(s, slot, v) {
  lastSave.set(s.id + ':' + slot, Date.now());
  lastFull.set(s.id + ':' + slot, Date.now());
  store.saveVillage(s.id, slot, v).catch(function (e) {
    console.error('[tár] rajtaütés mentése nem sikerült:', e.message);
  });
}

// -------------------------------------------------------------- uzenetek

const handlers = {
  // ------------------------------------------------------------ fiokok

  // Uj fiok. A nev egyben a falud gazdaja is lesz.
  register: async function (client, m) {
    const c = checkCredentials(m.username, m.email, m.password, m.password2);
    if (c.error) { send(client.ws, 'authError', { code: c.error }); return; }

    // Elore megnezzuk, mi utkozik, hogy pontosan tudjuk megmondani.
    try {
      if (await store.getUser(c.name)) { send(client.ws, 'authError', { code: 'nameTaken' }); return; }
      if (await store.getUserByEmail(c.mail)) { send(client.ws, 'authError', { code: 'emailTaken' }); return; }
    } catch (e) {
      console.error('[fiók] ellenőrzés hiba:', e.message);
    }

    const salt = randomBytes(16).toString('hex');
    const passHash = await hashPassword(c.pass, salt);
    const now = Date.now();
    let user;
    try {
      user = await store.createUser({
        username: c.name, email: c.mail, passHash: passHash, salt: salt,
        lang: cleanLang(m.lang), createdAt: now, lastSeen: now,
      });
    } catch (e) {
      console.error('[fiók] regisztráció hiba:', e.message);
      send(client.ws, 'authError', { code: 'serverBusy' });
      return;
    }
    if (!user) { send(client.ws, 'authError', { code: 'nameTaken' }); return; }

    const token = randomBytes(32).toString('hex');
    await store.setToken(user.username, token, now);
    client.user = user;
    client.name = user.username;
    send(client.ws, 'auth', Object.assign(authPayload(user, token), { registered: true }));
    sendHome(client);
    broadcastPresence(user.username);
  },

  // Belepes: nevvel VAGY e-mail cimmel
  login: async function (client, m) {
    const who = String(m.username || '').trim();
    const pass = String(m.password || '');
    let user = null;
    if (who) {
      user = who.includes('@')
        ? await store.getUserByEmail(who.toLowerCase())
        : await store.getUser(who);
    }
    if (!user) { send(client.ws, 'authError', { code: 'badLogin' }); return; }

    const hash = await hashPassword(pass, user.salt);
    if (!samePassword(hash, user.passHash)) {
      send(client.ws, 'authError', { code: 'badLogin' });
      return;
    }

    const now = Date.now();
    const token = randomBytes(32).toString('hex');
    await store.setToken(user.username, token, now);
    client.user = user;
    client.name = user.username;
    send(client.ws, 'auth', authPayload(user, token));
    sendHome(client);
    broadcastPresence(user.username);
  },

  // Visszalepes a korabbi jeggyel (ezt tarolja a bongeszo)
  resume: async function (client, m) {
    const token = String(m.token || '');
    const user = token.length === 64 ? await store.getUserByToken(token) : null;
    if (!user || (user.tokenAt && Date.now() - user.tokenAt > TOKEN_TTL)) {
      send(client.ws, 'authExpired', {});
      return;
    }
    client.user = user;
    client.name = user.username;
    await store.touchUser(user.username, Date.now());
    send(client.ws, 'auth', authPayload(user, token));
    sendHome(client);
    broadcastPresence(user.username);
  },

  logout: async function (client, m) {
    const who = client.user && client.user.username;
    leave(client);
    // csak EZT a jegyet vonjuk vissza — a tobbi gepeden bent maradsz
    if (m && m.token) {
      try { await store.dropToken(String(m.token)); } catch (e) { /* mindegy */ }
    }
    client.user = null;
    broadcastPresence(who);
    client.name = 'Névtelen';
    send(client.ws, 'loggedOut', {});
  },

  // A nyelvvalasztas a fiokhoz tartozik, igy barhonnan belepve ugyanaz marad.
  setLang: async function (client, m) {
    if (!client.user) return;
    const lang = cleanLang(m.lang);
    client.user.lang = lang;
    try { await store.setLang(client.user.username, lang); } catch (e) {
      console.error('[fiók] nyelv mentése nem sikerült:', e.message);
    }
    send(client.ws, 'lang', { lang: lang });
  },

  // ------------------------------------------------------------ regiok

  // Nyilvanos regiok listaja (a regiokezelo ehhez keri)
  list: function (client) {
    if (!requireUser(client)) return;
    send(client.ws, 'list', { sessions: sessionList() });
  },

  // Egy konkret regio adatlapja kod alapjan — privatot is meg lehet igy nezni
  region: function (client, m) {
    if (!requireUser(client)) return;
    const s = sessions.get(String(m.session || '').toUpperCase());
    if (!s) { send(client.ws, 'error', { message: 'Nincs ilyen régió.' }); return; }
    send(client.ws, 'region', { region: regionCard(s) });
  },

  // Uj regio alapitasa
  create: async function (client, m) {
    if (!requireUser(client)) return;
    const s = await newSession(m.name, m.isPublic, client.user.username);
    // az alapitonak megmutatjuk a regiot; a telket o valasztja ki
    send(client.ws, 'region', { region: regionCard(s), founded: true });
  },

  // Telek elfoglalasa egy regioban
  join: async function (client, m) {
    if (!requireUser(client)) return;
    const s = sessions.get(String(m.session || '').toUpperCase());
    if (!s) { send(client.ws, 'error', { message: 'Nincs ilyen régió.' }); return; }
    if (client.session) leave(client);

    // A telek a FIOKHOZ tartozik, nem egy begepelt nevhez.
    const name = client.user.username;

    // Egy fiokhoz egy falu: ha mar van, csak oda ulhetsz vissza.
    const home = homeOf(name);
    const wanted = m.slot == null ? null : (m.slot | 0);
    if (home && (home.session !== s.id || (wanted != null && wanted !== home.slot))) {
      send(client.ws, 'error', {
        code: 'hasVillage',
        message: `Már van falud a(z) ${home.name} (${home.session}) régióban. `
          + 'Előbb hagyd el, ha máshol akarsz kezdeni.',
        home: home,
      });
      sendHome(client);
      return;
    }

    const slot = slotFor(s, name, wanted);
    if (slot === -2) { send(client.ws, 'error', { message: 'Ezen a telken most játszik valaki.' }); return; }
    if (slot === -3) { send(client.ws, 'error', { message: 'Ez a telek már más faluja.' }); return; }
    if (slot < 0) { send(client.ws, 'error', { message: 'A régió megtelt (5 falu).' }); return; }

    // a sajat regi kapcsolatunkat lezarjuk, hogy ne maradjon szellem-ulo
    const previous = s.slots[slot];
    if (previous && previous !== client) {
      previous.session = null;
      previous.slot = -1;
      send(previous.ws, 'left', { reason: 'takenOver' });
    }

    client.session = s.id;
    client.slot = slot;
    client.name = name;
    s.slots[slot] = client;
    s.emptyAt = null;

    // A falud az adatbazisbol all helyre — a bongeszo mentese csak tartalek.
    const mine = s.villages[slot];
    let restore = null, restoredAt = 0;
    if (mine && mine.owner === name) {
      try {
        const saved = await store.getSave(s.id, slot);
        if (saved) { restore = saved.save; restoredAt = saved.at; }
      } catch (e) {
        console.error('[tár] mentés olvasása nem sikerült:', e.message);
      }
    }

    send(client.ws, 'joined', Object.assign(lobbyOf(s), {
      you: { id: client.id, slot: slot, name: name },
      // A SZERVER dont: ha itt nincs falud, akkor tenyleg nincs — a bongeszo
      // mentese nem tamaszthatja fel.
      hasVillage: !!(mine && mine.owner === name),
      restore: restore,
      restoredAt: restoredAt,
    }));
    broadcast(s, 'lobby', lobbyOf(s), client.id);

    // A regio chatje: aki most erkezik, lassa, mirol volt szo.
    try {
      const lines = await store.chatHistory(s.id, 40);
      if (lines && lines.length) send(client.ws, 'chatHistory', { session: s.id, lines: lines });
    } catch (e) {
      console.error('[tár] régió-chat olvasása nem sikerült:', e.message);
    }

    // "X belépett a játékba" — MINDENKINEK a regioban, a belepot is beleertve.
    // Korabban kihagytuk a belepot; ha epp egyedul volt fent a regioban,
    // ettol soha senki nem latta a sort.
    broadcast(s, 'chat', { line: systemLine(name + ' belépett a játékba.', s.id) });
  },

  leave: function (client) { leave(client); send(client.ws, 'left', {}); },

  // A falud vegleges elhagyasa: a telek felszabadul, es masok elfoglalhatjak.
  abandon: async function (client, m) {
    if (!requireUser(client)) return;
    const s = sessions.get(client.session);
    if (!s || client.slot < 0) return;
    const slot = client.slot;
    s.villages[slot] = null;
    lastSave.delete(s.id + ':' + slot);
    lastFull.delete(s.id + ':' + slot);
    try { await store.deleteVillage(s.id, slot); } catch (e) {
      console.error('[tár] falu törlése nem sikerült:', e.message);
    }
    // a telket is elengedjuk, hogy tenyleg felszabaduljon masok szamara
    leave(client);
    send(client.ws, 'abandoned', { session: s.id, slot: slot });
    send(client.ws, 'region', { region: regionCard(s) });
    sendHome(client);
  },

  // A jatekos kozzeteszi a SAJAT faluja allapotat. Csak a sajat helyere irhat.
  //   m.snap = a falu kornyeke (ezt latja a latogato)
  //   m.save = a teljes jatekallapot (ebbol all helyre belepeskor) — ritkabban
  publish: function (client, m) {
    if (!client.user) return;
    const s = sessions.get(client.session);
    if (!s || client.slot < 0) return;
    const now = Date.now();
    const old = s.villages[client.slot] || {};
    const v = {
      owner: client.name,
      snap: m.snap,
      save: m.save || old.save || null,
      level: m.level || 1,
      citizens: m.citizens || 0,
      at: now,
      shieldUntil: old.shieldUntil || 0,
      raidBy: old.raidBy || null,
      raidAt: old.raidAt || 0,
      reports: old.reports || [],
      slotIndex: client.slot,
      // a keszlet kulon tablaban is tarolodik, es innen szamoljuk a zsakmanyt
      res: cleanRes(m.res || resFromSnapshot(m.snap, client.slot) || old.res),
    };
    s.villages[client.slot] = v;

    store.saveResources(s.id, client.slot, v.res).catch(function (e) {
      console.error('[tár] készlet mentése nem sikerült:', e.message);
    });
    if (!old.owner) sendHome(client);      // most lett falud

    const key = s.id + ':' + client.slot;
    const last = lastSave.get(key) || 0;
    const lastF = lastFull.get(key) || 0;
    const withSave = !!m.save && now - lastF >= FULL_SAVE_EVERY;
    if (now - last < SAVE_EVERY && !withSave) return;

    lastSave.set(key, now);
    if (withSave) lastFull.set(key, now);
    store.saveVillage(s.id, client.slot, withSave ? v : { ...v, save: null })
      .catch(function (e) { console.error('[tár] mentés hiba:', e.message); });
  },

  // A regio OSSZES faluja egyben — ezeket toltjuk be a jatekos vilagaba.
  villages: async function (client, m) {
    if (!requireUser(client)) return;
    const id = String(m.session || client.session || '').toUpperCase();
    const s = sessions.get(id);
    if (!s) { send(client.ws, 'error', { message: 'Nincs ilyen régió.' }); return; }
    const out = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (i === client.slot) continue;               // a sajatod nalad van
      let v = s.villages[i];
      if (!v) continue;
      out.push({ slot: i, owner: v.owner, level: v.level, citizens: v.citizens, at: v.at, snap: v.snap });
    }
    send(client.ws, 'villages', { session: id, villages: out });
  },

  // Rajtautes inditasa a szomszedra. A vedo faluja lefoglalodik erre az idore.
  attack: async function (client, m) {
    if (!requireUser(client)) return;
    const s = sessions.get(client.session);
    if (!s) { send(client.ws, 'error', { message: 'Nem vagy régióban.' }); return; }
    const slot = m.slot | 0;
    if (slot === client.slot) { send(client.ws, 'raidDenied', { code: 'self' }); return; }

    const v = s.villages[slot];
    if (!v || !v.snap) { send(client.ws, 'raidDenied', { code: 'noVillage' }); return; }

    const now = Date.now();
    if (v.shieldUntil && v.shieldUntil > now) {
      send(client.ws, 'raidDenied', { code: 'shielded', seconds: Math.round((v.shieldUntil - now) / 1000) });
      return;
    }
    if (v.raidBy && v.raidBy !== client.id && now - v.raidAt < RAID_MAX) {
      send(client.ws, 'raidDenied', { code: 'busy' });
      return;
    }
    const cd = client.raidCooldown || 0;
    if (now < cd) {
      send(client.ws, 'raidDenied', { code: 'cooldown', seconds: Math.round((cd - now) / 1000) });
      return;
    }

    v.raidBy = client.id;
    v.raidAt = now;
    send(client.ws, 'attackData', { slot: slot, owner: v.owner, snap: v.snap });
    broadcast(s, 'lobby', lobbyOf(s));
  },

  // A tamado jelenti, mi lett a rajtautes vege.
  raidResult: async function (client, m) {
    if (!requireUser(client)) return;
    const s = sessions.get(client.session);
    if (!s) return;
    const slot = m.slot | 0;
    const v = s.villages[slot];
    if (!v || v.raidBy !== client.id) return;      // nem o foglalta le

    const now = Date.now();
    v.raidBy = null;
    v.shieldUntil = now + SHIELD_MS;
    client.raidCooldown = now + RAID_COOLDOWN;

    const destroyed = Array.isArray(m.destroyed) ? m.destroyed.slice(0, 400) : [];
    const destruction = Math.max(0, Math.min(100, m.destruction | 0));

    // A zsakmanyt a szerver szamolja ujra: annyit lehet elvinni, amennyi
    // tenylegesen van a vedonel — igy a tamado kliense nem tud tobbet kerni.
    const loot = {};
    const store0 = defenderRes(v);
    for (const k in m.loot || {}) {
      const have = Math.floor(store0[k] || 0);
      const want = Math.max(0, Math.floor(m.loot[k]));
      const cap = Math.floor(have * (destruction / 100) * 0.25);
      const take = Math.min(want, cap, have);
      if (take > 0) loot[k] = take;
    }

    const report = {
      by: client.name, on: v.owner, slot: slot,
      destruction: destruction, destroyed: destroyed, loot: loot,
      lost: m.lost | 0, sent: m.sent | 0, reason: String(m.reason || 'ended'),
      at: now,
    };

    const defender = s.slots[slot];
    if (defender) {
      // bent van: a sajat vilagaban vezeti at a karokat
      send(defender.ws, 'raided', { report: report });
    } else {
      // nincs bent: a tarolt mentesen vezetjuk at
      applyDamageToVillage(v, report);
      persistVillage(s, slot, v);
    }
    // a keszlet-tabla mindenkeppen kovesse a zsakmanyt
    if (v.res) {
      for (const k in loot) v.res[k] = Math.max(0, (v.res[k] || 0) - loot[k]);
      store.saveResources(s.id, slot, v.res).catch(function () {});
    }
    v.reports = (v.reports || []).concat([report]).slice(-20);
    send(client.ws, 'raidDone', { report: report });
    broadcast(s, 'lobby', lobbyOf(s));
  },

  // A sajat falunkat ert tamadasok jelentesei
  reports: function (client) {
    if (!requireUser(client)) return;
    const s = sessions.get(client.session);
    const v = s && client.slot >= 0 ? s.villages[client.slot] : null;
    send(client.ws, 'reports', { reports: v ? (v.reports || []) : [] });
  },

  // Latogatas: barmelyik menet barmelyik faluja megnezheto — csak nezni.
  visit: async function (client, m) {
    if (!requireUser(client)) return;
    const id = String(m.session || '').toUpperCase();
    const s = sessions.get(id);
    if (!s) { send(client.ws, 'error', { message: 'Nincs ilyen menet.' }); return; }
    const slot = m.slot | 0;
    let v = s.villages[slot];
    if (!v) {
      try { v = await store.getVillage(id, slot); } catch (e) { v = null; }
    }
    if (!v) {
      send(client.ws, 'error', { message: 'Ez a falu még nem osztotta meg magát — nézz vissza később.' });
      return;
    }
    send(client.ws, 'visit', {
      session: s.id,
      slot: slot,
      owner: v.owner,
      online: !!s.slots[slot],
      seed: s.seed,
      snap: v.snap,
      at: v.at,
    });
  },

  // Uzenet: 'global' = mindenki, 'region' = a regio jatekosai
  chat: function (client, m) {
    if (!requireUser(client)) return;
    const text = String(m.text || '').trim();
    if (!text) return;
    const channel = m.channel === 'region' ? 'region' : 'global';

    if (channel === 'region') {
      const s = sessions.get(client.session);
      if (!s) { send(client.ws, 'error', { message: 'Ehhez régióban kell lenned.' }); return; }
      const line = chatLine(client, text, 'region', s.id);
      keepChat(line);
      broadcast(s, 'chat', { line: line });
      return;
    }

    const line = chatLine(client, text, 'global');
    keepChat(line);
    for (const c of clients.values()) {
      if (c.user) send(c.ws, 'chat', { line: line });
    }
  },

  // A chat eddigi uzenetei. `session` nelkul a kozos csatorna jon.
  chatHistory: async function (client, m) {
    if (!requireUser(client)) return;
    const room = m && m.session ? String(m.session).toUpperCase() : null;
    let lines = [];
    try {
      lines = await store.chatHistory(room, 40);
    } catch (e) {
      console.error('[tár] chat-előzmény olvasása nem sikerült:', e.message);
      lines = room ? [] : globalChat.slice(-30);
    }
    send(client.ws, 'chatHistory', { session: room, lines: lines });
  },

  ping: function (client) { send(client.ws, 'pong', { t: Date.now() }); },
};

// ---------------------------------------------------------------- indulas

const http = createServer(function (req, res) {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      ok: true, store: store.kind, sessions: sessions.size, clients: clients.size,
    }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server: http, maxPayload: 8 * 1024 * 1024 });

wss.on('connection', function (ws) {
  const client = { id: nextClientId++, ws: ws, session: null, slot: -1, name: 'Névtelen' };
  clients.set(client.id, client);
  send(ws, 'hello', { id: client.id, max: MAX_PLAYERS });

  ws.on('message', function (raw) {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    const h = handlers[m.type];
    if (h) Promise.resolve(h(client, m)).catch(function (e) {
      console.error('[szerver] hiba a(z)', m.type, 'kezelesekor:', e.message);
    });
  });

  ws.on('close', function () {
    const who = client.user && client.user.username;
    leave(client);
    clients.delete(client.id);
    // a `leave` csak akkor kuld lobbyt, ha regioban ult — a fiok-szintu
    // allapot viszont igy is valtozott
    broadcastPresence(who);
  });
  ws.on('error', function () {});
});

// takaritas: a reg elhagyott falvak es a lejart belepesi jegyek eltunnek
const sweeper = setInterval(function () {
  const now = Date.now();
  if (store.sweepTokens) store.sweepTokens(now - TOKEN_TTL).catch(function () {});
  if (store.sweepChat) store.sweepChat().catch(function () {});   // a regi chat-sorok
  for (const s of sessions.values()) {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const v = s.villages[i];
      if (v && !s.slots[i] && now - v.at > KEEP_VILLAGE) s.villages[i] = null;
    }
  }
}, 60_000);
if (sweeper.unref) sweeper.unref();

http.listen(PORT, function () {
  console.log('Settleville szerver fut: http://localhost:' + PORT + '  (ws://localhost:' + PORT + ')');
});
