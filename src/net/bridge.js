// Osszekoti a jatekot a szerverrel.
//
// ALAPELV: a faludat mindig TE futtatod, a sajat gepeden. Senki nem veszi at
// es nem irja felul — igy az epuleteid nem veszhetnek el attol, hogy valaki
// kilep vagy megszakad a kapcsolata.
//
// Ami atmegy a halozaton:
//   * idorol idore kozzetesszuk a falud allapotat (a szerver ezt tarolja),
//   * letoltjuk a regio TOBBI faluját, es betoltjuk a te vilagodba, hogy
//     lasd oket es rajuk tudj tamadni,
//   * a rajtautes eredmenye oda-vissza.

import { snapshot, applySnapshot } from '../game/snapshot.js';
import { loadNeighbours, startRaid, applyRaidDamage } from '../game/raid.js';

const PUBLISH_EVERY = 8;      // masodperc: ilyen surun megy fel a falu adatlapja
const FULL_EVERY = 12;        // masodperc: ilyen surun megy fel a TELJES mentes
const NEIGHBOURS_EVERY = 30;  // masodperc: ilyen surun frissulnek a szomszedok
const VISIT_RADIUS = 34;      // mezo: ekkora kornyeket lat a latogato

export class NetBridge {
  constructor(net) {
    this.net = net;
    this.game = null;
    this.timer = 4;
    this.fullTimer = 8;
    this.nbTimer = 2;
    this.offs = [];
    this.onVisit = null;       // (payload) => void
    this.onChat = null;        // (msg) => void
    this.onRaid = null;        // (report, kind) => void
    this.lastPublish = 0;
  }

  attach(game) {
    this.detach();
    this.game = game;
    const n = this.net;

    // a rajtautes vegen magatol jelentunk a szervernek
    game.onRaidEnd = (report) => {
      n.raidResult(report);
      if (this.onRaid) this.onRaid(report, 'done');
      this.publish(true);
    };

    this.offs = [
      n.on('visit', (m) => { if (this.onVisit) this.onVisit(m); }),
      n.on('chat', (m) => { if (this.onChat) this.onChat(m); }),

      // a regio osszes faluja megerkezett
      n.on('villages', (m) => {
        if (!this.game) return;
        loadNeighbours(this.game, m.villages);
      }),

      // rajtautes indul: megkaptuk a vedo faluja friss kepet
      n.on('attackData', (m) => {
        if (!this.game) return;
        const r = startRaid(this.game, m.snap, m.slot, m.owner);
        if (this.onRaid) this.onRaid(r, 'start');
      }),

      // minket ert tamadas, es eppen bent vagyunk
      n.on('raided', (m) => {
        if (!this.game) return;
        applyRaidDamage(this.game, m.report);
        if (this.onRaid) this.onRaid(m.report, 'defended');
        this.publish(true);           // a kar azonnal felmegy a szerverre is
      }),
    ];

    this.nbTimer = 2;
  }

  detach() {
    for (const off of this.offs) off();
    this.offs = [];
    if (this.game) this.game.onRaidEnd = null;
  }

  // A falud kornyeke — ennyit lat belole a latogato es a tamado
  villageSnapshot() {
    const g = this.game;
    const slot = g.humanPlayer;
    const st = g.starts[slot] || g.starts[0];
    const hall = g.buildingsOf(slot, 'townhall')[0];
    const cx = hall ? Math.round(hall.tx) : st.x;
    const cy = hall ? Math.round(hall.ty) : st.y;
    const r = VISIT_RADIUS;
    return snapshot(g, {
      terrain: true,
      nodes: true,
      region: { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r },
    });
  }

  // A jatek fo ciklusabol hivjuk
  update(dt) {
    const n = this.net;
    if (!this.game || !n.online || !n.session) return;

    this.nbTimer -= dt;
    if (this.nbTimer <= 0) {
      this.nbTimer = NEIGHBOURS_EVERY;
      n.villages(n.session);
    }

    this.timer -= dt;
    this.fullTimer -= dt;
    if (this.timer > 0) return;
    this.timer = PUBLISH_EVERY;
    const withSave = this.fullTimer <= 0;
    if (withSave) this.fullTimer = FULL_EVERY;
    this.publish(withSave);
  }

  // Azonnali kozzetetel (pl. kilepes elott, hogy a haverod a frisset lassa).
  // `withSave` eseten a TELJES jatekallapot is felmegy — ez kerul az
  // adatbazisba, es ebbol all helyre a falud, ha barhol visszaulsz.
  publish(withSave = true) {
    const n = this.net;
    if (!this.game || !n.online || !n.session) return false;
    const g = this.game;
    const p = g.players[g.humanPlayer];
    n.send('publish', {
      snap: this.villageSnapshot(),
      save: withSave ? snapshot(g, { terrain: true, nodes: true }) : null,
      level: p.level,
      citizens: p.citizens,
      res: p.res,          // a szerver külön táblában is tárolja
    });
    this.lastPublish = Date.now();
    if (withSave) {
      this.fullTimer = FULL_EVERY;
      // A teljes allapot felment az adatbazisba. A bongeszoben tartott
      // masolatot SZANDEKOSAN nem dobjuk el: az a biztonsagi halo arra az
      // esetre, ha a szerver mentese elszallna vagy megszakadna a kapcsolat.
      if (this.onSaved) this.onSaved();
    }
    return true;
  }
}

// Egy kapott pillanatkepbol csak-nezos vilagot keszit.
export function makeVisitWorld(GameClass, payload) {
  const g = new GameClass({
    seed: payload.seed,
    players: 5,
    humanPlayer: payload.slot,
    readOnly: true,
  });
  applySnapshot(g, payload.snap);
  g.readOnly = true;
  const st = g.buildingsOf(payload.slot, 'townhall')[0] || g.starts[payload.slot];
  if (st) g.focusOn && g.focusOn(st.x ?? st.tx, st.y ?? st.ty);
  return g;
}
