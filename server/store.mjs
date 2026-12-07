// A menetek es a falvak tarolasa.
//
// Ket valtozat van, ugyanazzal a feluletttel:
//   * memoria — nem kell hozza semmi, de a szerver ujraindulasakor elvesz,
//   * MySQL — a falvak tulelik az ujraindulast.
//
// A valasztas a kornyezeti valtozokon mulik (server/.env vagy a parancssor):
//   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
// Ha nincs DB_NAME, a szerver a memoriat hasznalja, es ezt ki is irja.

import { RESOURCE_KINDS } from '../src/game/constants.js';

const MAX_PLAYERS = 5;

// A keszlet kulon tablaban el, nyersanyagonkent egy oszlopban — igy
// lekerdezheto (ranglista, zsakmany-ellenorzes), nem kell hozza a nagy
// JSON mentest kibontani. Az oszlopneveket a jatek nyersanyaglistajabol
// vezetjuk le, hogy sose csusszon el a ketto egymastol.
//   wheatSeed -> wheat_seed
export const RES_COLUMN = Object.fromEntries(
  RESOURCE_KINDS.map((k) => [k, k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())]),
);

export function emptyRes() {
  return Object.fromEntries(RESOURCE_KINDS.map((k) => [k, 0]));
}

// csak az ismert nyersanyagok, egesz szamra kerekitve
export function cleanRes(res) {
  const out = emptyRes();
  if (!res) return out;
  for (const k of RESOURCE_KINDS) {
    const v = Number(res[k]);
    out[k] = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }
  return out;
}

// ------------------------------------------------------------- memoria

// Ennyi uzenetet orzunk meg csatornankent. A regebbieket a takarito dobja.
export const CHAT_KEEP_DB = 200;

export function memoryStore() {
  const sessions = new Map();
  const users = new Map();      // kisbetus felhasznalonev -> fiok
  const tokens = new Map();     // jegy -> { user, at }
  const res = new Map();        // "kod:slot" -> keszlet
  const chat = new Map();       // regiokod (vagy null = kozos) -> uzenetek

  return {
    kind: 'memória',
    async init() {},

    // ----------------------------------------------------------- fiokok

    async createUser(u) {
      if (users.has(u.username.toLowerCase())) return null;
      const rec = { ...u, id: users.size + 1 };
      users.set(u.username.toLowerCase(), rec);
      return rec;
    },

    async getUser(username) { return users.get(String(username).toLowerCase()) || null; },

    async getUserByEmail(email) {
      const e = String(email).toLowerCase();
      for (const u of users.values()) if (u.email === e) return u;
      return null;
    },

    async getUserByToken(token) {
      const rec = tokens.get(token);
      if (!rec) return null;
      const u = users.get(rec.user);
      if (!u) return null;
      return { ...u, tokenAt: rec.at };
    },

    async setToken(username, token, at) {
      const key = String(username).toLowerCase();
      const u = users.get(key);
      if (!u) return;
      tokens.set(token, { user: key, at });
      u.lastSeen = at;
    },

    async dropToken(token) { tokens.delete(token); },

    async sweepTokens(before) {
      for (const [k, v] of tokens) if (v.at < before) tokens.delete(k);
    },

    async touchUser(username, at) {
      const u = users.get(String(username).toLowerCase());
      if (u) u.lastSeen = at;
    },

    async setLang(username, lang) {
      const u = users.get(String(username).toLowerCase());
      if (u) u.lang = lang;
    },

    // ---------------------------------------------------------- regiok

    async createSession(s) { sessions.set(s.id, s); return s; },

    async getSession(id) { return sessions.get(id) || null; },

    async listSessions() { return [...sessions.values()]; },

    async saveVillage(sessionId, slot, village) {
      const s = sessions.get(sessionId);
      if (!s) return;
      s.villages[slot] = village;
    },

    async getVillage(sessionId, slot) {
      const s = sessions.get(sessionId);
      return s ? s.villages[slot] || null : null;
    },

    async getSave(sessionId, slot) {
      const s = sessions.get(sessionId);
      const v = s && s.villages[slot];
      return v && v.save ? { save: v.save, at: v.at } : null;
    },

    async deleteVillage(sessionId, slot) {
      const s = sessions.get(sessionId);
      if (s) s.villages[slot] = null;
      res.delete(sessionId + ':' + slot);
    },

    async saveResources(sessionId, slot, r) {
      res.set(sessionId + ':' + slot, { ...cleanRes(r), at: Date.now() });
    },

    async getResources(sessionId, slot) {
      return res.get(sessionId + ':' + slot) || null;
    },

    async topResource(kind, limit) {
      const rows = [];
      for (const [key, r] of res) {
        const [sid, slot] = key.split(':');
        rows.push({ session: sid, slot: Number(slot), amount: r[kind] || 0 });
      }
      return rows.sort((a, b) => b.amount - a.amount).slice(0, limit || 10);
    },

    async deleteSession(id) { sessions.delete(id); chat.delete(null); chat.delete(id); },

    // ------------------------------------------------------------- chat

    async addChat(line) {
      const key = line.session || null;
      const arr = chat.get(key) || [];
      arr.push(line);
      if (arr.length > CHAT_KEEP_DB) arr.splice(0, arr.length - CHAT_KEEP_DB);
      chat.set(key, arr);
    },

    async chatHistory(sessionId, limit = 40) {
      const arr = chat.get(sessionId || null) || [];
      return arr.slice(-limit);
    },

    async sweepChat() {},

    async close() {},
  };
}

// --------------------------------------------------------------- MySQL

const RES_COLUMNS_SQL = RESOURCE_KINDS
  .map((k) => `     ${RES_COLUMN[k]} INT NOT NULL DEFAULT 0,`)
  .join('\n');

const SCHEMA = [
  // A jelszot sosem taroljuk nyersen: scrypt-tel keszult lenyomat + egyedi so.
  `CREATE TABLE IF NOT EXISTS users (
     id          INT AUTO_INCREMENT PRIMARY KEY,
     username    VARCHAR(24)  NOT NULL,
     email       VARCHAR(190) NOT NULL,
     pass_hash   CHAR(128)    NOT NULL,
     salt        CHAR(32)     NOT NULL,
     created_at  BIGINT       NOT NULL,
     last_seen   BIGINT       NULL,
     token       CHAR(64)     NULL,
     token_at    BIGINT       NULL,
     lang        VARCHAR(5)   NOT NULL DEFAULT 'en',
     UNIQUE KEY uniq_username (username),
     UNIQUE KEY uniq_email (email),
     KEY idx_token (token)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Egy fiokhoz tobb belepesi jegy is tartozhat (telefon + gep), es
  // kilepeskor csak az az egy szunik meg.
  `CREATE TABLE IF NOT EXISTS user_tokens (
     token       CHAR(64)     NOT NULL PRIMARY KEY,
     user_id     INT          NOT NULL,
     created_at  BIGINT       NOT NULL,
     KEY idx_user (user_id),
     CONSTRAINT fk_token_user FOREIGN KEY (user_id)
       REFERENCES users(id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS sessions (
     id          VARCHAR(8)   NOT NULL PRIMARY KEY,
     name        VARCHAR(64)  NOT NULL,
     seed        BIGINT       NOT NULL,
     created_at  BIGINT       NOT NULL,
     empty_at    BIGINT       NULL,
     is_public   TINYINT      NOT NULL DEFAULT 1,
     founder     VARCHAR(32)  NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  // Nyersanyagkeszlet falvankent, oszloponkent egy nyersanyag.
  `CREATE TABLE IF NOT EXISTS resources (
     session_id  VARCHAR(8)   NOT NULL,
     slot        TINYINT      NOT NULL,
     updated_at  BIGINT       NOT NULL,
${RES_COLUMNS_SQL}
     PRIMARY KEY (session_id, slot),
     CONSTRAINT fk_res_session FOREIGN KEY (session_id)
       REFERENCES sessions(id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  // `snap`  = a falu kornyeke, ezt latja a latogato,
  // `save`  = a TELJES jatekallapot, ebbol all helyre a falu belepeskor.
  `CREATE TABLE IF NOT EXISTS villages (
     session_id  VARCHAR(8)   NOT NULL,
     slot        TINYINT      NOT NULL,
     owner       VARCHAR(32)  NOT NULL,
     level       INT          NOT NULL DEFAULT 1,
     citizens    INT          NOT NULL DEFAULT 0,
     updated_at  BIGINT       NOT NULL,
     saved_at    BIGINT       NULL,
     snap        LONGTEXT     NOT NULL,
     save        LONGTEXT     NULL,
     PRIMARY KEY (session_id, slot),
     CONSTRAINT fk_village_session FOREIGN KEY (session_id)
       REFERENCES sessions(id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  // Chat-uzenetek. `session_id` NULL = a kozos (lobby) chat, kulonben a
  // regio sajat csatornaja. Igy egy tabla szolgalja ki mindkettot.
  `CREATE TABLE IF NOT EXISTS chat (
     id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
     session_id  VARCHAR(8)   NULL,
     author      VARCHAR(32)  NOT NULL,
     slot        TINYINT      NOT NULL DEFAULT -1,
     text        VARCHAR(300) NOT NULL,
     at          BIGINT       NOT NULL,
     INDEX idx_chat_room (session_id, id)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

// Korabbi adatbazishoz utolag hozzatesszuk a hianyzo oszlopokat.
const COLUMNS = [
  ['sessions', 'is_public', 'TINYINT NOT NULL DEFAULT 1'],
  ['sessions', 'founder', 'VARCHAR(32) NULL'],
  ['users', 'email', "VARCHAR(190) NOT NULL DEFAULT ''"],
  ['users', 'lang', "VARCHAR(5) NOT NULL DEFAULT 'en'"],
  ['villages', 'citizens', 'INT NOT NULL DEFAULT 0'],
  ['villages', 'saved_at', 'BIGINT NULL'],
  ['villages', 'save', 'LONGTEXT NULL'],
];

async function migrate(pool, database) {
  for (const [table, column, type] of COLUMNS) {
    const [rows] = await pool.query(
      `SELECT COUNT(*) n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [database, table, column],
    );
    if (rows[0].n === 0) {
      await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${type}`);
      console.log(`[tár] hozzáadva: ${table}.${column}`);
    }
  }
}

export async function mysqlStore(cfg) {
  const mysql = (await import('mysql2/promise')).default;

  // eloszor adatbazis nelkul csatlakozunk, hogy letre tudjuk hozni
  const boot = await mysql.createConnection({
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password,
  });
  await boot.query(
    `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  await boot.end();

  const pool = mysql.createPool({
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password,
    database: cfg.database, waitForConnections: true, connectionLimit: 8,
    charset: 'utf8mb4_unicode_ci',
  });
  for (const sql of SCHEMA) await pool.query(sql);
  await migrate(pool, cfg.database);

  function rowToSession(row, villages) {
    const slots = Array.from({ length: MAX_PLAYERS }, () => null);
    return {
      id: row.id,
      name: row.name,
      seed: Number(row.seed),
      createdAt: Number(row.created_at),
      emptyAt: row.empty_at == null ? null : Number(row.empty_at),
      isPublic: row.is_public !== 0,
      founder: row.founder || null,
      slots,
      villages: villages,
    };
  }

  // A listazashoz nem toltjuk be a nagy mentest, csak a falu adatlapjat.
  async function villagesOf(id) {
    const [rows] = await pool.query(
      `SELECT slot, owner, level, citizens, updated_at, saved_at, snap
       FROM villages WHERE session_id = ?`,
      [id],
    );
    const out = Array.from({ length: MAX_PLAYERS }, () => null);
    for (const r of rows) {
      let snap = null;
      try { snap = JSON.parse(r.snap); } catch (e) { snap = null; }
      if (!snap) continue;
      out[r.slot] = {
        owner: r.owner, level: r.level, citizens: r.citizens,
        at: Number(r.updated_at), savedAt: r.saved_at == null ? 0 : Number(r.saved_at),
        snap,
      };
    }
    return out;
  }

  function rowToUser(r) {
    if (!r) return null;
    return {
      id: r.id, username: r.username, email: r.email || '',
      lang: r.lang || 'en',
      passHash: r.pass_hash, salt: r.salt,
      createdAt: Number(r.created_at),
      lastSeen: r.last_seen == null ? 0 : Number(r.last_seen),
      token: r.token || null,
      tokenAt: r.token_at == null ? 0 : Number(r.token_at),
    };
  }

  return {
    kind: `MySQL (${cfg.database}@${cfg.host}:${cfg.port})`,
    async init() {},

    // ----------------------------------------------------------- fiokok

    async createUser(u) {
      try {
        const [res] = await pool.query(
          `INSERT INTO users (username, email, pass_hash, salt, lang, created_at, last_seen)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [u.username, u.email, u.passHash, u.salt, u.lang || 'en', u.createdAt, u.createdAt],
        );
        return { ...u, id: res.insertId };
      } catch (e) {
        // foglalt nev vagy e-mail — a hivo eldonti, melyikrol szol
        if (e.code === 'ER_DUP_ENTRY') return null;
        throw e;
      }
    },

    async getUser(username) {
      const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
      return rowToUser(rows[0]);
    },

    async getUserByEmail(email) {
      const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [String(email).toLowerCase()]);
      return rowToUser(rows[0]);
    },

    async getUserByToken(token) {
      const [rows] = await pool.query(
        `SELECT u.*, tk.created_at AS tk_at FROM user_tokens tk
         JOIN users u ON u.id = tk.user_id WHERE tk.token = ?`,
        [token],
      );
      if (!rows.length) return null;
      const u = rowToUser(rows[0]);
      u.tokenAt = Number(rows[0].tk_at);
      return u;
    },

    // Uj jegy — a regiek ervenyben maradnak, igy tobb gepen is bent lehetsz.
    async setToken(username, token, at) {
      const [rows] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
      if (!rows.length) return;
      await pool.query(
        'INSERT INTO user_tokens (token, user_id, created_at) VALUES (?, ?, ?)',
        [token, rows[0].id, at],
      );
      await pool.query('UPDATE users SET last_seen = ? WHERE id = ?', [at, rows[0].id]);
    },

    async dropToken(token) {
      await pool.query('DELETE FROM user_tokens WHERE token = ?', [token]);
    },

    // A lejart jegyek takaritasa
    async sweepTokens(before) {
      await pool.query('DELETE FROM user_tokens WHERE created_at < ?', [before]);
    },

    async touchUser(username, at) {
      await pool.query('UPDATE users SET last_seen = ? WHERE username = ?', [at, username]);
    },

    async setLang(username, lang) {
      await pool.query('UPDATE users SET lang = ? WHERE username = ?', [lang, username]);
    },

    // ---------------------------------------------------------- regiok

    async createSession(s) {
      await pool.query(
        `INSERT INTO sessions (id, name, seed, created_at, empty_at, is_public, founder)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [s.id, s.name, s.seed, s.createdAt, s.emptyAt, s.isPublic ? 1 : 0, s.founder],
      );
      return s;
    },

    async deleteVillage(sessionId, slot) {
      await pool.query('DELETE FROM villages WHERE session_id = ? AND slot = ?', [sessionId, slot]);
      await pool.query('DELETE FROM resources WHERE session_id = ? AND slot = ?', [sessionId, slot]);
    },

    // --------------------------------------------------------- keszlet

    async saveResources(sessionId, slot, r) {
      const clean = cleanRes(r);
      const cols = RESOURCE_KINDS.map((k) => RES_COLUMN[k]);
      const sql =
        `INSERT INTO resources (session_id, slot, updated_at, ${cols.join(', ')})
         VALUES (?, ?, ?, ${cols.map(() => '?').join(', ')})
         ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at), `
        + cols.map((c) => `${c} = VALUES(${c})`).join(', ');
      await pool.query(sql, [sessionId, slot, Date.now(), ...RESOURCE_KINDS.map((k) => clean[k])]);
    },

    async getResources(sessionId, slot) {
      const [rows] = await pool.query(
        'SELECT * FROM resources WHERE session_id = ? AND slot = ?', [sessionId, slot],
      );
      if (!rows.length) return null;
      const out = emptyRes();
      for (const k of RESOURCE_KINDS) out[k] = Number(rows[0][RES_COLUMN[k]]) || 0;
      out.at = Number(rows[0].updated_at);
      return out;
    },

    // Ranglista egy nyersanyagbol — ezert erdemes kulon tablaban tartani.
    async topResource(kind, limit = 10) {
      const col = RES_COLUMN[kind];
      if (!col) return [];
      const [rows] = await pool.query(
        `SELECT r.session_id, r.slot, r.${col} AS amount, v.owner
         FROM resources r LEFT JOIN villages v
           ON v.session_id = r.session_id AND v.slot = r.slot
         ORDER BY r.${col} DESC LIMIT ?`,
        [Number(limit) || 10],
      );
      return rows.map((x) => ({
        session: x.session_id, slot: x.slot, owner: x.owner || null, amount: Number(x.amount) || 0,
      }));
    },

    // ------------------------------------------------------------- chat

    async addChat(line) {
      await pool.query(
        'INSERT INTO chat (session_id, author, slot, text, at) VALUES (?, ?, ?, ?, ?)',
        [line.session || null, line.from, line.slot ?? -1, String(line.text).slice(0, 300), line.at],
      );
    },

    async chatHistory(sessionId, limit = 40) {
      const n = Math.max(1, Math.min(200, Number(limit) || 40));
      const [rows] = sessionId
        ? await pool.query(
            'SELECT * FROM chat WHERE session_id = ? ORDER BY id DESC LIMIT ?', [sessionId, n])
        : await pool.query(
            'SELECT * FROM chat WHERE session_id IS NULL ORDER BY id DESC LIMIT ?', [n]);
      return rows.reverse().map((r) => ({
        id: Number(r.id),
        from: r.author,
        slot: r.slot,
        channel: r.session_id ? 'region' : 'global',
        session: r.session_id || null,
        text: r.text,
        at: Number(r.at),
      }));
    },

    // Csatornankent csak az utolso CHAT_KEEP_DB uzenetet tartjuk meg.
    async sweepChat() {
      await pool.query(
        `DELETE c FROM chat c JOIN (
           SELECT id FROM (
             SELECT id, ROW_NUMBER() OVER (
               PARTITION BY IFNULL(session_id, '~') ORDER BY id DESC) AS rn
             FROM chat
           ) t WHERE t.rn > ?
         ) old ON old.id = c.id`,
        [CHAT_KEEP_DB],
      );
    },

    async getSession(id) {
      const [rows] = await pool.query('SELECT * FROM sessions WHERE id = ?', [id]);
      if (!rows.length) return null;
      return rowToSession(rows[0], await villagesOf(id));
    },

    async listSessions() {
      const [rows] = await pool.query('SELECT * FROM sessions ORDER BY created_at DESC LIMIT 100');
      const out = [];
      for (const r of rows) out.push(rowToSession(r, await villagesOf(r.id)));
      return out;
    },

    // A teljes mentest csak akkor irjuk felul, ha kaptunk ujat.
    async saveVillage(sessionId, slot, v) {
      if (v.save) {
        await pool.query(
          `INSERT INTO villages (session_id, slot, owner, level, citizens, updated_at, saved_at, snap, save)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE owner = VALUES(owner), level = VALUES(level),
             citizens = VALUES(citizens), updated_at = VALUES(updated_at),
             saved_at = VALUES(saved_at), snap = VALUES(snap), save = VALUES(save)`,
          [sessionId, slot, v.owner, v.level | 0, v.citizens | 0, v.at, v.at,
            JSON.stringify(v.snap), JSON.stringify(v.save)],
        );
        return;
      }
      await pool.query(
        `INSERT INTO villages (session_id, slot, owner, level, citizens, updated_at, snap)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE owner = VALUES(owner), level = VALUES(level),
           citizens = VALUES(citizens), updated_at = VALUES(updated_at), snap = VALUES(snap)`,
        [sessionId, slot, v.owner, v.level | 0, v.citizens | 0, v.at, JSON.stringify(v.snap)],
      );
    },

    async getVillage(sessionId, slot) {
      const [rows] = await pool.query(
        `SELECT owner, level, citizens, updated_at, saved_at, snap
         FROM villages WHERE session_id = ? AND slot = ?`,
        [sessionId, slot],
      );
      if (!rows.length) return null;
      let snap = null;
      try { snap = JSON.parse(rows[0].snap); } catch (e) { return null; }
      return {
        owner: rows[0].owner, level: rows[0].level, citizens: rows[0].citizens,
        at: Number(rows[0].updated_at),
        savedAt: rows[0].saved_at == null ? 0 : Number(rows[0].saved_at),
        snap,
      };
    },

    // A teljes jatekallapot — ezt csak belepeskor kerjuk le.
    async getSave(sessionId, slot) {
      const [rows] = await pool.query(
        'SELECT save, saved_at FROM villages WHERE session_id = ? AND slot = ?',
        [sessionId, slot],
      );
      if (!rows.length || !rows[0].save) return null;
      try {
        return { save: JSON.parse(rows[0].save), at: Number(rows[0].saved_at || 0) };
      } catch (e) { return null; }
    },

    async touchEmpty(id, at) {
      await pool.query('UPDATE sessions SET empty_at = ? WHERE id = ?', [at, id]);
    },

    async deleteSession(id) {
      await pool.query('DELETE FROM sessions WHERE id = ?', [id]);
    },

    async close() { await pool.end(); },
  };
}

// ------------------------------------------------------------ valasztas

export async function openStore(env = process.env) {
  if (!env.DB_NAME) {
    console.log('[tár] Nincs DB_NAME — memóriában tárolok (a szerver újraindulásakor elvesznek a falvak).');
    return memoryStore();
  }
  const cfg = {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME,
  };
  try {
    const store = await mysqlStore(cfg);
    console.log(`[tár] ${store.kind}`);
    return store;
  } catch (err) {
    console.error('[tár] Nem sikerült csatlakozni a MySQL-hez:', err.message);
    console.error('[tár] Memóriában folytatom. Ellenőrizd a server/.env beállításokat.');
    return memoryStore();
  }
}

export { MAX_PLAYERS };
