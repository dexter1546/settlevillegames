import { useState, useEffect, useCallback, useRef } from 'react';
import { Game } from './game/game.js';
import GameView from './ui/GameView.jsx';
import Hud from './ui/Hud.jsx';
import Lobby, { ChatPanel } from './ui/Lobby.jsx';
import Auth from './ui/Auth.jsx';
import { net } from './net/client.js';
import { NetBridge, makeVisitWorld } from './net/bridge.js';
import { raidForce, RAID } from './game/raid.js';
import { saveVillage, loadSave, dropSave, restoreInto, agoText } from './net/save.js';
import { t, getLang, setLang, onLangChange } from './i18n/index.js';
import { RESOURCE_ICON } from './game/constants.js';

const AUTOSAVE_EVERY = 30_000;   // fel percenkent mentjuk a falut

export default function App() {
  const [game, setGame] = useState(null);
  const [ui, setUi] = useState(null);
  const [placement, setPlacement] = useState(null);
  const [terraform, setTerraform] = useState(null);
  const [buildOpen, setBuildOpen] = useState(null); // null | 'build' | 'terra'
  const [help, setHelp] = useState(false);

  // halozat
  const [netStatus, setNetStatus] = useState(net.status);
  const [user, setUser] = useState(null);          // a belépett fiók
  const [authError, setAuthError] = useState(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [region, setRegion] = useState(null);      // a megnyitott régió adatlapja
  const [home, setHome] = useState(null);          // hol van a falud (egy fiók = egy falu)
  const lastSessionRef = useRef(null);
  const userRef = useRef(null);   // a fiok mindig friss ertekben kell a figyelokhoz
  const [lobby, setLobby] = useState(null);
  const [netError, setNetError] = useState(null);
  const [dropped, setDropped] = useState(null);   // kiesett a szerver: mit irjunk ki
  const [visit, setVisit] = useState(null);        // { game, owner, slot, session, at }
  const [restored, setRestored] = useState(null);  // "3 perce mentett falu"
  const [chat, setChat] = useState([]);
  const [raid, setRaid] = useState(null);          // épp futó rajtaütés
  const [report, setReport] = useState(null);      // csatajelentés
  const [raidDenied, setRaidDenied] = useState(null);

  // nyelvvaltaskor ujrarajzoljuk az egesz feluletet
  const [lang, setLangState] = useState(getLang());
  useEffect(() => onLangChange(setLangState), []);

  const bridgeRef = useRef(null);
  if (!bridgeRef.current) bridgeRef.current = new NetBridge(net);
  const bridge = bridgeRef.current;

  // ------------------------------------------------------ halozati esemenyek

  useEffect(() => {
    const offs = [
      net.on('status', (st) => {
        setNetStatus(st);
        // ha van jegyünk, a kliens magától visszalép — addig várakozó állapot
        if (st === 'online' && net.token && !net.user) setAuthBusy(true);
        if (st !== 'online') setAuthBusy(false);
      }),
      net.on('auth', (m) => {
        setUser(m.user);
        setAuthError(null);
        setAuthBusy(false);
        // a fiokhoz mentett nyelv nyer — igy barhonnan belepve ugyanaz fogad
        if (m.user.lang && m.user.lang !== getLang()) setLang(m.user.lang);
      }),
      net.on('authError', (m) => {
        setAuthError(m.code ? t('auth.err.' + m.code) : m.message);
        setAuthBusy(false);
      }),
      net.on('authExpired', () => {
        setUser(null); setAuthBusy(false);
        setAuthError(t('auth.err.expired'));
      }),
      net.on('loggedOut', () => {
        setUser(null); setLobby(null); setRegion(null); setGame(null); setUi(null);
        setAuthError(null);
      }),
      net.on('list', (m) => setSessions(m.sessions || [])),
      net.on('region', (m) => { setRegion(m.region); setNetError(null); }),
      net.on('joined', (m) => {
        lastSessionRef.current = m.session;
        setLobby(m);
        setNetError(null);
        net.region(m.session);          // a telkek frissülnek a régió lapján
      }),
      net.on('lobby', (m) => {
        setLobby((cur) => (cur ? { ...cur, players: m.players } : cur));
        setRegion((cur) => (cur && cur.id === m.session ? { ...cur, plots: m.players } : cur));
      }),
      net.on('left', () => setLobby(null)),
      net.on('abandoned', (m) => {
        // a böngészőben tárolt mentést is el kell dobni, különben ugyanarra
        // a telekre visszaülve feltámadna a már törölt falu
        if (m.session || lastSessionRef.current) {
          dropSave(m.session || lastSessionRef.current, m.slot, m.owner || (userRef.current ? userRef.current.name : null));
        }
        setLobby(null);
        setRestored(null);
      }),
      net.on('home', (m) => setHome(m.home || null)),
      net.on('error', (m) => setNetError(m.message)),
      net.on('chat', (m) => setChat((c) => [...c.slice(-120), m.line])),
      // Az elozmeny CSAK a sajat csatornajat cserelje le: a kozos es a regio
      // chat ugyanabban a listaban el, es korabban a masodik elozmeny
      // kitorolte az elsot.
      net.on('chatHistory', (m) => setChat((cur) => {
        const ch = m.session ? 'region' : 'global';
        const keep = cur.filter((l) => l.channel !== ch);
        const seen = new Set(keep.map((l) => l.id));
        const fresh = (m.lines || []).filter((l) => !seen.has(l.id));
        return [...keep, ...fresh].sort((a, b) => a.at - b.at).slice(-200);
      })),
      net.on('raidDenied', (m) => {
        setRaidDenied(t('raid.denied.' + m.code, { n: m.seconds || 0 }));
        setTimeout(() => setRaidDenied(null), 5000);
      }),
    ];
    net.connect();          // a belépő képernyőn is kell a kapcsolat
    return () => offs.forEach((off) => off());
  }, []);

  useEffect(() => { userRef.current = user; }, [user]);

  // ------------------------------------------------------------- jatek indul

  const start = useCallback((session, slot) => {
    if (!session || net.session !== session) return;   // csak a saját telkedre léphetsz be
    const seed = net.seed;
    const g = new Game({ seed, players: 5, humanPlayer: slot, regionEpoch: net.createdAt || 0 });

    // Az ADATBÁZIS a mérvadó. Ha a szerver szerint ezen a telken nincs falud
    // (mert töröltétek, vagy elhagytad), akkor tiszta lappal kezdesz — és a
    // böngészőben maradt mentést is eldobjuk, nehogy feltámassza a régit.
    const me = user ? user.name : null;
    // a fiok nelkuli regi mentest csak akkor fogadjuk el, ha a szerver
    // szerint tenyleg a te falud all ezen a telken
    const local = loadSave(session, slot, me, !!net.hasVillage);
    const server = net.restore ? { snap: net.restore, at: net.restoredAt || 0 } : null;

    // Csak akkor kezdünk tiszta lappal, ha a szerver KIFEJEZETTEN azt mondja,
    // hogy ezen a telken nincs falud. Ha a mező hiányzik (régebbi szerver)
    // vagy nem tudjuk, inkább visszatöltünk — a kétségből sosem törlünk.
    if (net.knowsVillage && !net.hasVillage) {
      if (local) dropSave(session, slot, me);
      setRestored(null);
    } else {
      // van falud a szerveren: onnan töltünk, a helyi csak akkor, ha frissebb
      // (pl. a legutóbbi percek még nem értek fel)
      const useLocal = local && (!server || local.at > server.at + 1000);
      const pick = useLocal ? local : server;
      if (pick && restoreInto(g, pick)) {
        setRestored(t(useLocal ? 'game.restoredLocal' : 'game.restoredServer') + ', ' + agoText(pick.at));
        // A távollét alatt a vetés tovább érett — ezt most vezetjük át.
        const away = g.advanceOffline((Date.now() - (pick.at || Date.now())) / 1000);
        if (away && (away.ripened || away.regrown)) {
          const bits = [];
          if (away.ripened) bits.push(t('game.awayRipe', { n: away.ripened }));
          if (away.regrown) bits.push(t('game.awayTrees', { n: away.regrown }));
          setTimeout(() => g.notify(
            t('game.awayBack', { when: agoText(pick.at), what: bits.join(' · ') }), 'good',
          ), 300);
        }
      } else setRestored(null);
    }

    g.netSession = session;
    g.netSlot = slot;
    g.playerName = user ? user.name : null;   // a hősöd a te nevedet viseli
    window.__game = g;                 // konzolbol elerheto (hibakereseshez)
    bridge.attach(g);
    setPlacement(null);
    setTerraform(null);
    setBuildOpen(null);
    setVisit(null);
    setGame(g);
    setUi(g.getUiState());
  }, [bridge, user]);

  // ---------------------------------------------------------------- latogatas

  useEffect(() => {
    const off = net.on('visit', (m) => {
      const g = makeVisitWorld(Game, m);
      setVisit({ game: g, owner: m.owner, slot: m.slot, session: m.session, at: m.at, online: m.online });
      setNetError(null);
    });
    return off;
  }, []);

  const goVisit = useCallback((session, slot) => {
    setNetError(null);
    net.connect();
    net.visit(session, slot);
  }, []);

  const endVisit = useCallback(() => setVisit(null), []);

  // ------------------------------------------------ HUD frissites es mentes

  useEffect(() => {
    if (!game) return;
    const id = setInterval(() => setUi(game.getUiState()), 100);
    return () => clearInterval(id);
  }, [game]);

  // rajtaütés: indulás, vége, és amikor minket támadnak
  useEffect(() => {
    bridge.onRaid = (data, kind) => {
      if (kind === 'start') {
        if (data && data.error) setRaidDenied(t('raid.denied.' + data.error));
        else setRaid(data.raid);
      } else if (kind === 'done') {
        setRaid(null);
        setReport({ ...data, mine: true });
      } else if (kind === 'defended') {
        setReport({ ...data, mine: false });
      }
    };
    return () => { bridge.onRaid = null; };
  }, [bridge]);

  // a bridge oran belul teszi kozze a falut
  useEffect(() => {
    if (!game) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      bridge.update((now - last) / 1000);
      last = now;
    }, 1000);
    return () => clearInterval(id);
  }, [game, bridge]);

  // helyi mentes: fel percenkent es kilepeskor
  useEffect(() => {
    if (!game) return;
    // Biztonsági másolat a böngészőbe. Az SQL dönti el, melyiket töltjük
    // vissza, de a másolat MINDIG készül: egy F5 vagy egy megszakadt
    // kapcsolat nem viheti el a játékos munkáját.
    const periodic = () => saveVillage(game, game.netSession, game.netSlot);
    // Ablakbezáráskor viszont mindig mentünk: a hálózati küldés ilyenkor már
    // nem biztos, hogy kimegy, és nem veszhet el az utolsó pár perc.
    const onUnload = () => saveVillage(game, game.netSession, game.netSlot);

    const id = setInterval(periodic, AUTOSAVE_EVERY);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      clearInterval(id);
      window.removeEventListener('beforeunload', onUnload);
      periodic();
    };
  }, [game]);

  const refresh = useCallback(() => { if (game) setUi(game.getUiState()); }, [game]);

  // Fontos változás (épület lerakás, fejlesztés, vetés) után NE várjunk a
  // következő körre: mentsünk azonnal helyben, és küldjük fel a szervernek is.
  // Így egy F5 legfeljebb pár másodpercet vihet el, nem perceket.
  const saveNow = useCallback(() => {
    if (!game) return;
    saveVillage(game, game.netSession, game.netSlot);
    bridge.publish(true);
  }, [game, bridge]);

  // annyit figyelunk, valtozott-e az epuletek szama — az a "komoly" valtozas
  const buildCountRef = useRef(0);
  const afterCommand = useCallback(() => {
    if (!game) return;
    const n = game.buildings.filter((b) => b.player === game.humanPlayer).length;
    if (n !== buildCountRef.current) {
      buildCountRef.current = n;
      saveNow();
    }
  }, [game, saveNow]);


  // Visszavonulás: a rajtaütés azonnal véget ér, a sereg hazamegy.
  const finishNow = useCallback(() => {
    if (!game || !game.raid) return;
    game.raid.endsAt = game.time;
  }, [game]);

  // Nyelvváltás: a fiókhoz is elmentjük, hogy máshonnan belépve is ez fogadjon.
  const changeLang = useCallback((next) => {
    setLangState(next);
    if (net.user) net.setLang(next);
    if (game) setUi(game.getUiState());
  }, [game]);

  // Kilépés a lobbyba. A falud előbb lementődik és felmegy a szerverre, csak
  // utána engedjük el — így semmi nem vész el, és a szomszédok is a frisset
  // látják. A telked a régióban marad, bármikor visszaülhetsz.
  // `online: false` — a szerver nem elerheto, ezert nem publikalunk es nem
  // kerunk regio-adatlapot; a falu a bongeszo mentesebe kerul.
  const leaveGame = useCallback((online = true) => {
    if (!game) return;
    saveVillage(game, game.netSession, game.netSlot);
    if (online) {
      bridge.publish(true);
      bridge.detach();
      if (game.netSession) net.region(game.netSession);
    } else {
      bridge.detach();
    }
    window.__game = null;
    setPlacement(null);
    setTerraform(null);
    setBuildOpen(null);
    setHelp(false);
    setReport(null);
    setRaid(null);
    setUi(null);
    setGame(null);
  }, [game, bridge]);

  // Ha a szerver tartosan elerhetetlen, nincs ertelme a jatekban ragadni:
  // a szomszedok nem frissulnek, a portya nem megy, a mentes nem jut fel.
  // Adunk neki par masodperc turelmi idot (rovid szakadasbol a kliens
  // magatol visszalep), utana mentunk es visszateszunk a lobbyba.
  const DROP_GRACE = 8000;
  useEffect(() => {
    if (!game) return undefined;
    if (netStatus === 'online') return undefined;
    const id = setTimeout(() => {
      setDropped(t('net.droppedToLobby'));
      leaveGame(false);
    }, DROP_GRACE);
    return () => clearTimeout(id);
  }, [game, netStatus, leaveGame]);

  // ha visszaall a kapcsolat, a figyelmeztetes eltunik
  useEffect(() => { if (netStatus === 'online') setDropped(null); }, [netStatus]);

  const exitToLobby = useCallback(() => {
    if (!game) return;
    if (game.raid) {
      if (!window.confirm(t('game.exitDuringRaid'))) return;
      game.raid.endsAt = game.time;      // a rajtaütés lezárul, a sereg hazamegy
    }
    leaveGame(true);
  }, [game, leaveGame]);


  // Új falu ugyanazon a telken: a mentés törlődik a gépedről és a szerverről is.
  const newVillage = useCallback(() => {
    if (!game) return;
    if (!window.confirm(t('game.newVillageConfirm'))) return;
    dropSave(game.netSession, game.netSlot, game.playerName);
    net.restore = null;
    net.restoredAt = 0;
    start(game.netSession, game.netSlot);
    setTimeout(() => bridge.publish(true), 500);   // a szerveren se maradjon a régi
  }, [game, start, bridge]);

  // ------------------------------------------------------------------ kepek

  if (visit) {
    return (
      <VisitScreen
        visit={visit}
        onBack={endVisit}
        hasHome={!!game}
      />
    );
  }

  if (!user) {
    return (
      <Auth net={net} netStatus={netStatus} error={authError} busy={authBusy} onLang={changeLang} />
    );
  }

  if (!game || !ui) {
    return (
      <Lobby
        net={net}
        netStatus={netStatus}
        sessions={sessions}
        lobby={lobby}
        error={netError}
        notice={dropped}
        region={region}
        user={user}
        chat={chat}
        home={home}
        onPlay={(session, slot) => start(session, slot)}
        onVisit={goVisit}
        onLang={changeLang}
      />
    );
  }

  const army = raidForce(game).length;
  const raidLeft = raid ? Math.max(0, Math.round(raid.endsAt - game.time)) : 0;

  const neighbours = lobby && game.netSession
    ? lobby.players.filter((p) => p.owner && p.slot !== game.netSlot)
    : [];

  return (
    <div className="app">
      <GameView
        game={game}
        placement={placement}
        setPlacement={(t) => { setPlacement(t); if (t) setTerraform(null); }}
        terraform={terraform}
        setTerraform={(t) => { setTerraform(t); if (t) setPlacement(null); }}
        buildOpen={buildOpen}
        setBuildOpen={setBuildOpen}
        onCommand={() => { refresh(); afterCommand(); }}
      />
      <Hud
        game={game}
        ui={ui}
        placement={placement}
        setPlacement={(t) => { setPlacement(t); if (t) setTerraform(null); }}
        terraform={terraform}
        setTerraform={(t) => { setTerraform(t); if (t) setPlacement(null); }}
        buildOpen={buildOpen}
        setBuildOpen={setBuildOpen}
        onCommand={() => { refresh(); afterCommand(); }}
        onHelp={() => setHelp(true)}
        onRestart={() => newVillage()}
        onExit={exitToLobby}
      />

      {netStatus !== 'online' && (
        <div className="offline-bar">
          <span className="dot offline" />
          {t('net.lostBar')}
        </div>
      )}

      {neighbours.length > 0 && (
        <div className="neighbours">
          <div className="nb-head">{t('game.neighbours', { code: game.netSession })}</div>
          {neighbours.map((p) => (
            <div key={p.slot} className="nb-row">
              <button className="nb" onClick={() => goVisit(game.netSession, p.slot)}>
                <span className={'vdot p' + p.slot} />
                <span className="nb-name">{p.owner}</span>
                <span className="nb-lv">
                  {p.level ? t('common.level', { n: p.level }) : '—'}
                </span>
                <span
                  className={'nb-on' + (p.online ? ' up' : '')}
                  title={!p.online
                    ? t('game.nbOffline')
                    : (p.here ? t('game.nbHere') : t('game.nbAway'))}
                >
                  <i />
                  {p.online ? t('game.nbOnline') : t('game.nbOffline')}
                </span>
              </button>
              <button
                className={'nb-atk' + (p.shielded || raid || !army ? ' disabled' : '')}
                title={p.shielded
                  ? t('raid.denied.shielded', { n: p.shieldFor })
                  : (!army ? t('raid.denied.noArmy') : t('raid.attackHint', { name: p.owner }))}
                onClick={() => {
                  if (p.shielded || raid || !army) return;
                  net.attack(p.slot);
                }}
              >⚔</button>
            </div>
          ))}
        </div>
      )}

      {raid && (
        <div className="raid-bar">
          <span className="raid-tag">{t('raid.tag')}</span>
          <b>{t('visit.of', { name: raid.owner })}</b>
          <span className="raid-time">{Math.floor(raidLeft / 60)}:{String(raidLeft % 60).padStart(2, '0')}</span>
          <span className="muted">{t('raid.hint')}</span>
          <button className="ghost" onClick={() => game.onRaidEnd && finishNow()}>
            {t('raid.retreat')}
          </button>
        </div>
      )}

      {raidDenied && <div className="toast bad">{raidDenied}</div>}

      {report && (
        <RaidReport report={report} onClose={() => setReport(null)} />
      )}

      {restored && (
        <div className="toast" onClick={() => setRestored(null)}>
          {t('game.restored', { from: restored })}
        </div>
      )}

      <ChatPanel
        net={net}
        chat={chat}
        channel="region"
        me={user.name}
        disabled={!game.netSession}
        compact
      />

      {help && (
        <HelpModal
          onClose={() => setHelp(false)}
          onRestart={() => { setHelp(false); newVillage(); }}
          onExit={() => { setHelp(false); exitToLobby(); }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------- latogatas */

function VisitScreen({ visit, onBack, hasHome }) {
  const [ui, setUi] = useState(() => visit.game.getUiState());
  useEffect(() => {
    const id = setInterval(() => setUi(visit.game.getUiState()), 200);
    return () => clearInterval(id);
  }, [visit]);

  const p = visit.game.players[visit.slot];
  return (
    <div className="app visiting">
      <GameView
        game={visit.game}
        placement={null}
        setPlacement={() => {}}
        terraform={null}
        setTerraform={() => {}}
        buildOpen={null}
        setBuildOpen={() => {}}
        onCommand={() => {}}
      />
      <div className="visit-bar">
        <span className="visit-tag">{t('visit.tag')}</span>
        <b>{t('visit.of', { name: visit.owner })}</b>
        <span className="muted">
          {visit.online ? t('visit.playing') : t('visit.away')}
          {' · '}{t('visit.snapshotAge', { when: agoText(visit.at) })}
        </span>
        <span className="visit-stat">⭐ {t('common.level', { n: p ? p.level : 1 })}</span>
        <span className="visit-stat">🧑‍🌾 {t('visit.citizens', { n: ui ? ui.citizens : 0 })}</span>
        <span className="visit-note">{t('visit.note')}</span>
        <button className="primary" onClick={onBack}>
          {hasHome ? t('visit.back') : t('visit.backMenu')}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ csatajelentés */

function RaidReport({ report, onClose }) {
  const loot = Object.entries(report.loot || {});
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal report" onClick={(e) => e.stopPropagation()}>
        <h2>{report.mine ? t('raid.reportMine') : t('raid.reportTheirs')}</h2>
        <div className="report-head">
          <b>{report.mine
            ? t('visit.of', { name: report.owner })
            : t('raid.attackedBy', { name: report.by || '?' })}</b>
          <span className={'destruction' + (report.destruction >= 50 ? ' big' : '')}>
            {report.destruction}%
          </span>
        </div>
        <div className="report-rows">
          <div><span>{t('raid.sent')}</span><b>{report.sent ?? '—'}</b></div>
          <div><span>{t('raid.lost')}</span><b>{report.lost ?? 0}</b></div>
          <div><span>{t('raid.ruined')}</span><b>{(report.destroyed || []).length}</b></div>
        </div>
        {loot.length > 0 ? (
          <div className="loot">
            <span className="loot-head">{report.mine ? t('raid.looted') : t('raid.lootedFromYou')}</span>
            {loot.map(([k, v]) => (
              <span className="loot-item" key={k}>{RESOURCE_ICON[k]} {v}</span>
            ))}
          </div>
        ) : (
          <div className="loot empty">{t('raid.noLoot')}</div>
        )}
        <div className="modal-actions">
          <button className="primary" onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ sugo */

function HelpModal({ onClose, onRestart, onExit }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{t('help.title')}</h2>
        <ul className="help-list">
          <li>{t('help.hero')}</li>
          <li>{t('help.house')}</li>
          <li>{t('help.field')}</li>
          <li>{t('help.sow')}</li>
          <li>{t('help.bread')}</li>
          <li>{t('help.time')}</li>
          <li>{t('help.own')}</li>
        </ul>
        <div className="help-keys">
          <li><kbd>B</kbd> · <kbd>N</kbd> · <kbd>Ctrl+A</kbd> — {t('help.keys1')}</li>
          <li><kbd>WASD</kbd> · <kbd>⚙</kbd> · <kbd>F1</kbd> — {t('help.keys2')}</li>
        </div>
        <div className="modal-actions">
          <button className="ghost" onClick={onRestart}>{t('game.newVillage')}</button>
          <button className="ghost" onClick={onExit}>⏏ {t('game.toLobby')}</button>
          <button className="primary" onClick={onClose}>{t('help.backToGame')}</button>
        </div>
      </div>
    </div>
  );
}
