import { useState, useEffect, useRef } from 'react';
import { PLAYERS, MAX_PLAYERS } from '../game/constants.js';
import { agoText } from '../net/save.js';
import { t } from '../i18n/index.js';
import { LangPicker } from './Auth.jsx';

// Regiokezelo.
//
// Egy REGIO egy kozos vilag, benne ot TELEKKEL. Kivalasztod, melyik telket
// foglalod el, es ott epited fel a faludat. A regio lehet nyilvanos (barki
// belephet) vagy privat (csak kod alapjan).
//
// A tobbi telken lako falut meg tudod nezni — akkor is, ha a gazdaja eppen
// egy masik regioban jatszik. Latogatokent semmit nem valtoztathatsz.

export default function Lobby({
  net, netStatus, sessions, region, lobby, error, user, chat, home, onPlay, onVisit, onLang, notice, }) {
  const [tab, setTab] = useState('regions');    // regions | region | visit
  const [code, setCode] = useState('');
  const [newName, setNewName] = useState('');
  const [isPublic, setIsPublic] = useState(true);

  useEffect(() => {
    net.connect();
    net.list();
    net.chatHistory();
    const id = setInterval(() => {
      if (tab === 'regions') net.list();
      else if (region) net.region(region.id);
    }, 4000);
    return () => clearInterval(id);
  }, [net, tab, region]);

  // ha megnyilt egy regio adatlapja, oda ugrunk
  useEffect(() => { if (region) setTab('region'); }, [region]);

  const myName = user.name;
  const online = netStatus === 'online';
  const statusText = t('net.' + (['offline', 'connecting', 'online', 'error'].includes(netStatus)
    ? netStatus : 'offline'));

  const openRegion = (id) => { net.region(id); };
  const inRegion = lobby && region && lobby.session === region.id;
  // van mar falud, de nem ebben a regioban? akkor itt nem foglalhatsz telket
  const elsewhere = !!(home && region && home.session !== region.id);

  // Ha egy telekre belepunk, de meg nem ulunk rajta, eloszor elfoglaljuk, es
  // amint a szerver visszaigazolta, belepunk a faluba.
  const [entering, setEntering] = useState(null);
  useEffect(() => {
    if (entering == null || !region) return;
    if (lobby && lobby.session === region.id && net.slot === entering) {
      setEntering(null);
      onPlay(region.id, entering);
    }
  }, [entering, lobby, region, net.slot, onPlay]);

  const enterPlot = (slot, seated) => {
    if (seated) { onPlay(region.id, slot); return; }
    setEntering(slot);
    net.join(region.id, myName, slot);
  };

  return (
    <div className="gate lobby-screen">
      <div className="lobby-shell">

        {/* ------------------------------------------------------- fejléc */}
        <header className="lobby-head">
          <h1>{t('app.title')}</h1>
          <div className="head-right">
            <LangPicker onLang={onLang} compact />
            <span className={'conn ' + netStatus} title={statusText}>
              <i /> {statusText}
            </span>
            <span className="user-chip">
              <span className="avatar">{myName.slice(0, 1).toUpperCase()}</span>
              <b>{myName}</b>
            </span>
            <button className="linkish" onClick={() => net.logout()}>{t('auth.logout')}</button>
          </div>
        </header>

        <div className="lobby-body">
          {/* --------------------------------------------------- fő oszlop */}
          <main className="lobby-main">
            <p className="lobby-lead">{t('lobby.lead')}</p>

            <div className="tabs slim">
              <button
                className={'tab' + (tab === 'regions' ? ' active' : '')}
                onClick={() => setTab('regions')}
              >{t('lobby.tab.regions')}</button>
              <button
                className={'tab' + (tab === 'region' ? ' active' : '')}
                disabled={!region}
                onClick={() => region && setTab('region')}
              >{region ? region.name : t('lobby.tab.region')}</button>
              <button
                className={'tab' + (tab === 'visit' ? ' active' : '')}
                onClick={() => setTab('visit')}
              >{t('lobby.tab.visit')}</button>
            </div>

            {/* ---------------------------------------------- régiók listája */}
            {tab === 'regions' && (
              <div className="tab-body">
                <div className="toolbar">
                  <input
                    className="grow"
                    value={newName}
                    maxLength={40}
                    placeholder={t('lobby.newRegionName')}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                  <button
                    className={'pubtog' + (isPublic ? ' on' : '')}
                    title={isPublic ? t('lobby.publicHint') : t('lobby.privateHint')}
                    onClick={() => setIsPublic((v) => !v)}
                  >{isPublic ? t('lobby.public') : t('lobby.private')}</button>
                  <button
                    className="primary"
                    disabled={!online}
                    onClick={() => net.create(newName.trim() || (myName + ' vidéke'), isPublic)}
                  >{t('lobby.found')}</button>
                </div>

                <div className="toolbar">
                  <input
                    className="codebox grow"
                    value={code}
                    maxLength={5}
                    placeholder={t('lobby.regionCode')}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                  <button disabled={!online || code.length < 4} onClick={() => openRegion(code)}>
                    {t('lobby.openRegion')}
                  </button>
                </div>

                <div className="list-head">
                  {t('lobby.publicRegions')} {sessions.length > 0 && `(${sessions.length})`}
                </div>

                {sessions.length === 0 && (
                  <div className="empty-note">
                    {online ? t('lobby.noRegions') : t('lobby.noServer')}
                  </div>
                )}

                <div className="region-grid">
                  {sessions.map((s) => (
                    <button className="region-card" key={s.id} onClick={() => openRegion(s.id)}>
                      <span className="rc-top">
                        <span className="code">{s.id}</span>
                        <span className="rc-free">{t('lobby.freePlots', { n: s.free })}</span>
                      </span>
                      <span className="rc-name">{s.name}</span>
                      <span className="rc-plots">
                        {s.plots.map((p) => (
                          <i
                            key={p.slot}
                            className={'pd' + (p.owner ? ' taken p' + p.slot : '') + (p.here ? ' live' : '')}
                            title={p.owner
                              ? `${p.owner}${p.here ? ' — ' + t('lobby.inside') : ''}`
                              : t('lobby.plotFree')}
                          />
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* -------------------------------------------- egy régió telkei */}
            {tab === 'region' && region && (
              <div className="tab-body">
                <div className="region-head">
                  <div>
                    <b>{region.name}</b>
                    <span className="muted">
                      {' '}{region.isPublic ? t('lobby.public') : t('lobby.private')}
                      {region.founder && ' · ' + t('lobby.foundedBy', { name: region.founder })}
                    </span>
                  </div>
                  <span className="code" title={t('lobby.codeHint')}>{region.id}</span>
                </div>

                {home && home.session !== region.id && (
                  <div className="serverhint">
                    {t('lobby.oneVillage', { name: home.name })}
                    <button className="linkish" onClick={() => openRegion(home.session)}>
                      {t('lobby.goHome')}
                    </button>
                  </div>
                )}

                <div className="plots">
                  {region.plots.map((p) => {
                    // a falu a fiokodhoz tartozik — akkor is, ha eppen nem ulsz rajta
                    const mine = !!p.owner && p.owner === myName;
                    const seated = inRegion && net.slot === p.slot;
                    return (
                      <div
                        key={p.slot}
                        className={'plot' + (p.free ? ' free' : '') + (mine ? ' mine' : '')}
                        style={{ '--plot': PLAYERS[p.slot].color }}
                      >
                        <div className="plot-head">
                          <span className="plot-flag" />
                          <b>{PLAYERS[p.slot].name}</b>
                          {p.here && <span className="live-tag">{t('lobby.inside')}</span>}
                        </div>
                        {p.owner ? (
                          <>
                            <div className="plot-owner">
                              {p.owner}{mine && ' — ' + t('common.you')}
                            </div>
                            <div className="plot-stats">
                              <span>⭐ {t('common.level', { n: p.level || 1 })}</span>
                              <span>🧑‍🌾 {p.citizens || 0}</span>
                            </div>
                            <div className="plot-seen">
                              {t('lobby.updated', { when: agoText(p.seen) })}
                            </div>
                            {mine ? (
                              <button
                                className="primary"
                                disabled={!online}
                                onClick={() => enterPlot(p.slot, seated)}
                              >{t('lobby.enterVillage')}</button>
                            ) : (
                              <button className="mini" onClick={() => onVisit(region.id, p.slot)}>
                                {t('lobby.visitIt')}
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="plot-owner free">{t('lobby.plotFree')}</div>
                            <div className="plot-seen">{t('lobby.plotStart')}</div>
                            <button
                              className="primary"
                              disabled={!online || elsewhere}
                              title={elsewhere ? t('lobby.oneVillage', { name: home.name }) : ''}
                              onClick={() => enterPlot(p.slot, false)}
                            >{t('lobby.claim')}</button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {inRegion && (
                  <div className="toolbar end">
                    <button className="primary big" onClick={() => onPlay(region.id, net.slot)}>
                      {t('lobby.enterVillageAs', { name: PLAYERS[net.slot].name })}
                    </button>
                    <button className="ghost" onClick={() => net.leave()}>
                      {t('lobby.leaveRegion')}
                    </button>
                    <button
                      className="ghost danger"
                      title={t('lobby.abandonHint')}
                      onClick={() => {
                        if (window.confirm(t('lobby.abandonConfirm'))) net.abandon();
                      }}
                    >{t('lobby.abandon')}</button>
                  </div>
                )}
              </div>
            )}

            {/* ------------------------------------------------- látogatás */}
            {tab === 'visit' && (
              <div className="tab-body">
                <p className="hint">{t('lobby.visitLead')}</p>
                <div className="toolbar">
                  <input
                    className="codebox grow"
                    value={code}
                    maxLength={5}
                    placeholder={t('lobby.regionCode')}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                  <button disabled={!online || code.length < 4} onClick={() => openRegion(code)}>
                    {t('lobby.openRegion')}
                  </button>
                </div>
                {region && (
                  <>
                    <div className="list-head">{region.name} — {region.id}</div>
                    <div className="visit-list">
                      {region.plots.filter((p) => p.owner).map((p) => (
                        <div className="visit-row" key={p.slot}>
                          <span className={'vdot p' + p.slot} />
                          <span className="sname">{p.owner}</span>
                          <span className="scount">
                            {t('common.level', { n: p.level || 1 })} ·{' '}
                            {t('lobby.citizensShort', { n: p.citizens || 0 })}
                          </span>
                          <button className="mini" onClick={() => onVisit(region.id, p.slot)}>
                            {t('lobby.visitIt')}
                          </button>
                        </div>
                      ))}
                      {region.plots.every((p) => !p.owner) && (
                        <div className="empty-note">{t('lobby.noVillages')}</div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {notice && <div className="net-notice">{notice}</div>}
            {error && <div className="net-error">{error}</div>}
          </main>

          {/* ----------------------------------------------------- chat */}
          <ChatPanel net={net} chat={chat} channel="global" me={myName} />
        </div>

        <footer className="lobby-foot">
          <span>{t('lobby.footer', { n: MAX_PLAYERS })}</span>
          <span>{t('lobby.keys', { b: 'B', n: 'N', wasd: 'WASD' })}</span>
        </footer>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- chat */

// A lobbyban a KOZOS chat megy (mindenki, aki fent van), a jatekban pedig a
// REGIOS (a szomszedaid). Ezert a csatorna nem valtogathato: mindig az, ami
// az adott helyen ertelmes.
export function ChatPanel({ net, chat, channel = 'global', me, compact, disabled }) {
  const [text, setText] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    if (endRef.current) endRef.current.scrollIntoView({ block: 'end' });
  }, [chat]);

  const send = (e) => {
    if (e) e.preventDefault();
    const v = text.trim();
    if (!v || disabled) return;
    net.chat(v, channel);
    setText('');
  };

  const lines = (chat || []).filter((l) => l.channel === channel);
  const global = channel === 'global';

  return (
    <aside className={'chat-panel' + (compact ? ' compact' : '')}>
      <div className="chat-head one">
        <span className="chan-title">
          {global ? '🌍' : '🏘️'} {global ? t('chat.global') : t('chat.region')}
        </span>
        <span className="chan-note">{global ? t('chat.globalNote') : t('chat.regionNote')}</span>
      </div>

      <div className="chat-log">
        {lines.length === 0 && <div className="empty-note">{t('chat.empty')}</div>}
        {lines.map((l) => (l.system ? (
          <div className="chat-line system" key={l.id}>{l.text}</div>
        ) : (
          <div className={'chat-line' + (l.from === me ? ' mine' : '')} key={l.id}>
            <span className="chat-from">{l.from}</span>
            <span className="chat-text">{l.text}</span>
          </div>
        )))}
        <div ref={endRef} />
      </div>

      <form className="chat-input" onSubmit={send}>
        <input
          value={text}
          maxLength={300}
          disabled={disabled}
          placeholder={disabled ? t('chat.needRegion') : t('chat.placeholder')}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="primary" type="submit" disabled={disabled || !text.trim()}>➤</button>
      </form>
    </aside>
  );
}
