// Kapcsolat a jatekszerverrel.
//
// Egyszeru uzenetkuldo reteg: csatlakozas, menetek listaja, csatlakozas
// menethez, parancsok kuldese, allapot fogadasa, latogatas.

const DEFAULT_URL = (() => {
  if (typeof window === 'undefined') return 'ws://localhost:8787';
  const env = import.meta.env && import.meta.env.VITE_SERVER;
  if (env) return env;
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  // fejlesztes kozben a Vite az 5173-on fut, a szerver a 8787-en
  const host = window.location.hostname || 'localhost';
  return `${proto}://${host}:8787`;
})();

const TOKEN_KEY = 'kiralysagok:jegy';

function storedToken() {
  try { return localStorage.getItem(TOKEN_KEY) || null; } catch (e) { return null; }
}

export class NetClient {
  constructor(url = DEFAULT_URL) {
    this.url = url;
    this.ws = null;
    this.id = null;
    this.session = null;
    this.slot = -1;
    this.players = [];
    this.you = null;
    this.restore = null;
    this.user = null;                 // a belepett fiok
    this.token = storedToken();       // a bongeszoben orzott belepesi jegy
    this.status = 'offline';   // offline | connecting | online | error
    this.listeners = new Map();
    this.retry = 0;
    this.wantOpen = false;
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event).delete(fn);
  }

  emit(event, data) {
    const set = this.listeners.get(event);
    if (set) for (const fn of set) fn(data);
    const any = this.listeners.get('*');
    if (any) for (const fn of any) fn(event, data);
  }

  get online() { return this.status === 'online'; }
  get inSession() { return this.status === 'online' && !!this.session; }

  connect() {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    this.wantOpen = true;
    // Csak az elso probalkozasnal irjuk ki, hogy "csatlakozas" — utana mar
    // nem hitegetunk, hanem latszik, hogy nincs kapcsolat.
    this.status = this.everFailed ? 'offline' : 'connecting';
    this.emit('status', this.status);
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (e) {
      this.status = 'error';
      this.emit('status', this.status);
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.retry = 0;
      this.everFailed = false;
      this.status = 'online';
      this.emit('status', this.status);
      // Elobb a fiokot vesszuk vissza, utana a telket. A szerver a `resume`
      // valaszaban erositi meg, hogy ervenyes-e meg a jegy.
      if (this.token) this.resume(this.token);
      else if (this.lastJoin) {
        this.join(this.lastJoin.session, this.lastJoin.name, this.lastJoin.slot);
      }
    };
    ws.onclose = () => {
      this.everFailed = true;
      this.status = 'offline';
      this.session = null;
      this.slot = -1;
      this.emit('status', this.status);
      if (this.wantOpen) {
        this.retry = Math.min(8, this.retry + 1);
        setTimeout(() => this.connect(), 500 * this.retry);
      }
    };
    ws.onerror = () => {
      this.everFailed = true;
      this.status = 'error';
      this.emit('status', this.status);
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      this.handle(m);
    };
  }

  disconnect() {
    this.wantOpen = false;
    if (this.ws) this.ws.close();
    this.ws = null;
    this.status = 'offline';
    this.emit('status', this.status);
  }

  handle(m) {
    switch (m.type) {
      case 'hello':
        this.id = m.id;
        break;
      case 'home':
        this.home = m.home || null;      // hol van a falud (regio + telek)
        break;
      case 'auth':
        this.user = m.user;
        this.token = m.token;
        try { localStorage.setItem(TOKEN_KEY, m.token); } catch (e) { /* mindegy */ }
        // ha jatek kozben szakadt meg a kapcsolat, most ulunk vissza a telkunkre
        if (this.lastJoin) this.join(this.lastJoin.session, this.lastJoin.name, this.lastJoin.slot);
        break;
      case 'authExpired':
      case 'loggedOut':
        this.user = null;
        this.token = null;
        this.session = null;
        this.slot = -1;
        this.home = null;
        try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* mindegy */ }
        break;
      case 'joined':
        this.session = m.session;
        this.slot = m.you.slot;
        this.you = m.you;
        this.players = m.players;
        this.seed = m.seed;
        this.createdAt = m.createdAt || 0;   // a regio inditasa: ebbol megy a kozos ora
        this.restore = m.restore || null;
        this.restoredAt = m.restoredAt || 0;
        // a regi szerver nem kuldi ezt a mezot — ilyenkor nem "nincs falu",
        // hanem "nem tudjuk", es nem szabad rola dontest hozni
        this.knowsVillage = Object.prototype.hasOwnProperty.call(m, 'hasVillage');
        this.hasVillage = !!m.hasVillage;
        this.lastJoin = { session: m.session, name: m.you.name, slot: m.you.slot };
        break;
      case 'lobby':
        this.players = m.players;
        break;
      case 'left':
      case 'abandoned':
        this.session = null;
        this.slot = -1;
        this.lastJoin = null;
        this.restore = null;
        this.restoredAt = 0;
        this.home = null;
        break;
      default:
        break;
    }
    this.emit(m.type, m);
  }

  send(type, data) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify({ type, ...data }));
    return true;
  }

  // --------------------------------------------------------- menetek

  // ---------------------------------------------------------- fiokok

  register(username, email, password, password2, lang) {
    this.send('register', { username, email, password, password2, lang });
  }
  login(username, password) { this.send('login', { username, password }); }
  resume(token) { this.send('resume', { token }); }
  setLang(lang) { this.send('setLang', { lang }); }
  logout() {
    const token = this.token;
    this.token = null;
    this.user = null;
    this.lastJoin = null;
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* mindegy */ }
    this.send('logout', { token });
  }

  // --------------------------------------------------------- regiok

  list() { this.send('list', {}); }
  region(session) { this.send('region', { session }); }
  create(name, isPublic) { this.send('create', { name, isPublic }); }
  // `slot` = a valasztott telek; ha nincs megadva, a szerver keres egyet
  join(session, name, slot) { this.send('join', { session, name, slot }); }
  leave() { this.lastJoin = null; this.send('leave', {}); }
  abandon() { this.lastJoin = null; this.send('abandon', {}); }
  // channel: 'global' (mindenki) vagy 'region' (a régiód játékosai)
  chat(text, channel = 'global') { this.send('chat', { text, channel }); }
  // `session` nelkul a kozos csatorna elozmenye jon, kulonben a regioe
  chatHistory(session) { this.send('chatHistory', session ? { session } : {}); }

  // --------------------------------------------------------- jatekmenet

  // a sajat falud kozzetetele (a NetBridge hivja)
  publish(snap, level) { this.send('publish', { snap, level }); }
  // egy masik falu megnezese — barmelyik menetbol
  visit(session, slot) { this.send('visit', { session, slot }); }

  // --------------------------------------------------------- rajtautes

  // a regio osszes faluja (ezeket toltjuk be a vilagba)
  villages(session) { this.send('villages', { session }); }
  // tamadas inditasa a szomszedra
  attack(slot) { this.send('attack', { slot }); }
  // a rajtautes eredmenye
  raidResult(report) {
    if (!report) return;
    this.send('raidResult', {
      slot: report.slot,
      destroyed: report.destroyed,
      destruction: report.destruction,
      loot: report.loot,
      lost: report.lost,
      sent: report.sent,
      reason: report.reason,
    });
  }
  // a minket ert tamadasok jelentesei
  reports() { this.send('reports', {}); }
}

export const net = new NetClient();
export { DEFAULT_URL };
