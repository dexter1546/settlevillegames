import { useState, useEffect } from 'react';
import Minimap from './Minimap.jsx';
import { t } from '../i18n/index.js';
import {
  BUILDINGS, UNITS, BUILD_MENU, WORKPLACES, TERRAFORM,
  RESOURCE_ICON, RESOURCE_LABEL, xpToNext, MAX_LEVEL, moodOf, CRAFT_KINDS, CROP_KINDS, CROPS,
} from '../game/constants.js';

const RES_ORDER = ['food', 'wood', 'stone', 'ore', 'gold'];

// Ha a hos ki van jelolve, o menjen aratni — kulonben a jatek valaszt embert.
function heroId(game) {
  const hero = game.heroOf(game.humanPlayer);
  return hero && game.selection.has(hero.id) ? hero.id : null;
}

export default function Hud({
  game, ui, placement, setPlacement, terraform, setTerraform,
  buildOpen, setBuildOpen, onCommand, onHelp, onRestart, onExit,
}) {

  const selectHero = () => {
    const hero = game.heroOf(game.humanPlayer);
    if (!hero) return;
    game.selection.clear();
    game.selection.add(hero.id);
    game.focusOn && game.focusOn(hero.x, hero.y);
    onCommand();
  };

  const selectGroup = (n) => {
    const set = game.groups.get(n);
    if (!set || !set.size) return;
    game.selection.clear();
    for (const id of set) if (game.entities.get(id)) game.selection.add(id);
    onCommand();
  };

  const selectArmy = () => {
    game.selection.clear();
    for (const u of game.units) {
      if (u.player === game.humanPlayer && u.type !== 'citizen' && u.type !== 'hero') game.selection.add(u.id);
    }
    onCommand();
  };

  return (
    <>
      {/* ---------------------------------------------------------- felso sav */}
      <div className="topbar">
        <div
          className={'village' + (ui.village.max ? ' maxed' : '')}
          title={
            ui.village.max
              ? 'A falu elérte a legmagasabb szintet.'
              : `Falu-szint ${ui.village.level} — ${ui.village.xp}/${ui.village.need} XP
`
                + `Parcellák: ${ui.fields.used}/${ui.fields.cap}`
                + (ui.village.nextUnlock
                  ? `
A ${ui.village.nextUnlock.level}. szinten ${ui.village.nextUnlock.slots} parcella lesz.`
                  : '')
          }
        >
          <span className="village-lv">{ui.village.level}</span>
          <span className="village-body">
            <span className="village-name">Falu</span>
            <span className="village-bar">
              <i style={{ width: `${Math.round(ui.village.pct * 100)}%` }} />
            </span>
          </span>
        </div>
        <div className="groups">
          <button
            className={'slot hero' + (ui.hero.alive ? '' : ' dead')}
            onClick={selectHero}
            title="Hős kijelölése (F1)"
          >
            <span className="slot-ico">🦸</span>
            {ui.hero.alive
              ? <span className="slot-tag">{ui.hero.level}</span>
              : <span className="slot-tag bad">{ui.hero.respawnIn ?? '✕'}</span>}
          </button>
          {ui.groups.map((g, i) => (
            <button
              key={i}
              className={'slot' + (g ? '' : ' empty')}
              onClick={() => selectGroup(i + 1)}
              title={g ? `${g.count} egység — ${i + 1} gomb` : `Üres csoport (Ctrl+${i + 1})`}
            >
              <span className="slot-ico">{g ? g.icon : ''}</span>
              <span className="slot-num">{i + 1}</span>
              {g && <span className="slot-tag">{g.count}</span>}
            </button>
          ))}
        </div>

        <div className="res-bar">
          {RES_ORDER.map((r) => {
            const full = ui.res[r] >= ui.storage - 0.5;
            return (
              <div
                className={'res' + (full ? ' pop full' : '')}
                key={r}
                title={r === 'food'
                  ? `Élelem — raktár: ${ui.storage} · a lakosok ${ui.foodUse}/perc-et esznek`
                  : `${RESOURCE_LABEL[r]} — raktárkapacitás: ${ui.storage}`}
              >
                <span className="ico">{RESOURCE_ICON[r]}</span>
                <span className="val">{Math.floor(ui.res[r])}</span>
                <span className="cap">/{ui.storage}</span>
              </div>
            );
          })}
          {(CROP_KINDS.some((k) => ui.res[k] > 0) || ui.fields.total > 0) && (
            <>
              <div className="sep" />
              {CROP_KINDS.map((r) => (
                <div className="res" key={r} title={RESOURCE_LABEL[r]}>
                  <span className="ico">{RESOURCE_ICON[r]}</span>
                  <span className="val">{Math.floor(ui.res[r])}</span>
                </div>
              ))}
              <div className="res seeds" title="Vetőmagok: búza / kukorica">
                <span className="ico">🌱</span>
                <span className="val">{Math.floor(ui.res.wheatSeed)}/{Math.floor(ui.res.cornSeed)}</span>
              </div>
              <div
                className={'res plots' + (ui.fields.used >= ui.fields.cap ? ' full' : '')}
                title={`Parcellák: ${ui.fields.used}/${ui.fields.cap}`
                  + (ui.village.nextUnlock
                    ? ` — a ${ui.village.nextUnlock.level}. falu-szinten ${ui.village.nextUnlock.slots} lesz`
                    : '')}
              >
                <span className="ico">🟩</span>
                <span className="val">{ui.fields.used}/{ui.fields.cap}</span>
              </div>
              {ui.fields.ready > 0 && (
                <button
                  className="res ready"
                  title="Aratásra kész parcellák — kattints, és learatják"
                  onClick={() => { game.harvestAll(0); onCommand(); }}
                >
                  <span className="ico">🌾</span>
                  <span className="val">{ui.fields.ready}</span>
                </button>
              )}
            </>
          )}
          {CRAFT_KINDS.some((k) => ui.res[k] > 0) && (
            <>
              <div className="sep" />
              {CRAFT_KINDS.filter((k) => ui.res[k] > 0).map((r) => (
                <div className="res" key={r} title={`${RESOURCE_LABEL[r]} — raktár: ${ui.storage}`}>
                  <span className="ico">{RESOURCE_ICON[r]}</span>
                  <span className="val">{Math.floor(ui.res[r])}</span>
                </div>
              ))}
            </>
          )}
          <div className="sep" />
          <div
            className={'res pop' + (ui.citizens >= ui.citizenCap ? ' full' : '')}
            title="Lakosok / lakóhelyek — építs Házat többért"
          >
            <span className="ico">🧑‍🌾</span>
            <span className="val">{ui.citizens}/{ui.citizenCap}</span>
          </div>
          <div
            className={'res pop' + (ui.soldiers >= ui.soldierCap ? ' full' : '')}
            title="Katonák / létszámkeret — fejleszd a Városházát"
          >
            <span className="ico">⚔️</span>
            <span className="val">{ui.soldiers}/{ui.soldierCap}</span>
          </div>
          {ui.starving && <div className="res starve" title="Elfogyott az élelem, a lakosok halnak">⚠ Éhínség</div>}
          {ui.taxWaiting > 0 && (
            <div className="res tax" title="Beszedésre váró adó a házakban">
              <span className="ico">💰</span>
              <span className="val">{ui.taxWaiting}</span>
            </div>
          )}
          {ui.idleCitizens > 0 && (
            <button
              className="res idle"
              title="Munka nélküli lakosok — kattints a szabad munkahelyekért (. gomb)"
              onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '.' }))}
            >
              <span className="ico">💤</span>
              <span className="val">{ui.idleCitizens}</span>
            </button>
          )}
        </div>

        <div className="top-right">
          <div className={'daychip' + (ui.night > 0.5 ? ' night' : '')} title="Napszak">
            <span className="day-ico">{ui.phase.icon}</span>
            <span className="day-txt">
              {ui.day}. nap · {ui.phase.name}
              {ui.sleeping > 0 && <em> · {ui.sleeping} alszik</em>}
            </span>
            <i className="day-bar"><b style={{ width: ui.dayProgress * 100 + '%' }} /></i>
          </div>
          <div className="clock" title="A nap állása a faluban">{ui.clock}</div>
          <button className="chip" onClick={onHelp} title={t('help.title')}>?</button>
          <button
            className="chip exit"
            onClick={onExit}
            title={t('game.toLobbyHint')}
          >⏏ {t('game.toLobby')}</button>
        </div>
      </div>

      {/* ------------------------------------------------------- cel-panel */}
      <Objective objective={ui.objective} />

      <div className="toasts">
        {ui.notifications.map((n) => (
          <div
            key={n.id}
            className={'toast ' + n.kind}
            style={{ animationDuration: (n.dur || 5) + 's' }}
          >{n.text}</div>
        ))}
      </div>

      {/* ---------------------------------------------------------- minimap */}
      <div className="minimap-wrap">
        <Minimap game={game} onCommand={onCommand} />
      </div>

      {/* ------------------------------------------------- kijelolt elem */}
      {ui.selection.length > 0 && (
        <SelectionCard
          game={game} ui={ui} sel={ui.selection} onCommand={onCommand}
          terraform={terraform} setTerraform={setTerraform}
        />
      )}

      {/* ------------------------------------------------- also jobb sarok */}
      {buildOpen === 'build' && (
        <BuildPalette
          game={game}
          ui={ui}
          placement={placement}
          setPlacement={setPlacement}
          onCommand={onCommand}
        />
      )}
      {buildOpen === 'terra' && (
        <TerraPalette
          game={game} ui={ui} terraform={terraform}
          setTerraform={setTerraform} onCommand={onCommand}
        />
      )}
      <div className="modebar">
        <button
          className={'mode' + (buildOpen === 'build' ? ' active' : '')}
          onClick={() => setBuildOpen(buildOpen === 'build' ? null : 'build')}
        >
          <span className="mode-ico">🔨</span>
          <span>Építés</span>
          <kbd>B</kbd>
        </button>
        <button
          className={'mode' + (buildOpen === 'terra' ? ' active' : '')}
          onClick={() => setBuildOpen(buildOpen === 'terra' ? null : 'terra')}
        >
          <span className="mode-ico">🌱</span>
          <span>Tereprendezés</span>
          <kbd>N</kbd>
        </button>
        <button className="mode" onClick={selectArmy}>
          <span className="mode-ico">⚔️</span>
          <span>Sereg</span>
          <kbd>Ctrl+A</kbd>
        </button>
      </div>

      {ui.status !== 'playing' && (
        <div className="overlay">
          <div className="modal">
            <h1>{ui.status === 'won' ? '🏆 Győzelem!' : '💀 Vereség'}</h1>
            <p>
              {ui.status === 'won'
                ? 'A Vörös Horda elbukott. A királyság a tiéd!'
                : 'Elveszett a Városháza és a Hős is. A királyság elbukott.'}
            </p>
            <div className="stats">
              <div><b>{formatTime(ui.time)}</b><span>Eltelt idő</span></div>
              <div><b>{ui.score.kills}</b><span>Legyőzött</span></div>
              <div><b>{ui.score.tax}</b><span>Beszedett adó</span></div>
              <div><b>{Math.round(Object.values(ui.score.gathered).reduce((a, b) => a + b, 0))}</b><span>Kitermelve</span></div>
            </div>
            <button className="primary" onClick={onRestart}>Új játék</button>
          </div>
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------- epitesi paletta */

function BuildPalette({ game, ui, placement, setPlacement, onCommand }) {
  return (
    <div className="palette">
      <div className="palette-head">
        {ui.hasTownhall
          ? 'Építés — kattints, majd helyezd el a pályán · R = forgatás'
          : 'Előbb a Városházát építsd fel (ingyenes) — addig más nem építhető'}
      </div>
      {ui.hasTownhall && nothingAffordable(ui) && (
        <div className="palette-hint">
          Egyik épületre sincs elég nyersanyagod. Jelöld ki a Hőst, és jobb klikk
          egy fára vagy sziklára — ő azonnal a készletedbe termel.
        </div>
      )}
      <div className="palette-grid">
        {BUILD_MENU.map((type) => {
          const def = BUILDINGS[type];
          // Miert nem epitheto most? Ha van ok, a gomb halvany — de attol meg
          // KATTINTHATO marad, es kattintasra meg is mondja. Nemán tiltani a
          // legrosszabb, mert a jatekos csak annyit lat, hogy nem tortenik semmi.
          const why = buildBlockReason(type, def, ui);
          const noPlots = def.farmland && ui.fields.used >= ui.fields.cap;
          return (
            <button
              key={type}
              className={'bcard' + (why ? ' disabled' : '') + (placement === type ? ' active' : '')}
              onClick={() => {
                if (why) { game.notify(why, 'warn'); onCommand(); return; }
                setPlacement(placement === type ? null : type);
              }}
              title={why || (def.farmland
                ? `${def.desc}

Parcellák: ${ui.fields.used}/${ui.fields.cap}`
                  + (ui.village.nextUnlock
                    ? ` — a ${ui.village.nextUnlock.level}. falu-szinten ${ui.village.nextUnlock.slots} lesz`
                    : '')
                : def.desc)}
            >
              <span className="bcard-ico">{def.icon}</span>
              <span className="bcard-name">{def.name}</span>
              {def.farmland
                ? <span className={'plot-tag' + (noPlots ? ' full' : '')}>{ui.fields.used}/{ui.fields.cap} parcella</span>
                : <Cost cost={def.cost} res={ui.res} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------ tereprendezes menu */

function TerraPalette({ game, ui, terraform, setTerraform, onCommand }) {
  // Nincs külön Tereprendező: a munkát a lakosaid és a Hős végzik el.
  const hands = ui.citizens + (ui.hero.alive ? 1 : 0);
  return (
    <div className="palette">
      <div className="palette-head">
        Tereprendezés — {hands > 0
          ? 'válassz munkát, majd kattints a saját területeden'
          : 'kell hozzá egy lakos vagy a Hős'}
      </div>
      <div className="terra-grid wide">
        {Object.values(TERRAFORM).map((t) => {
          const ok = canAfford(ui.res, t.cost) && hands > 0;
          return (
            <button
              key={t.key}
              className={'terra' + (ok ? '' : ' disabled') + (terraform === t.key ? ' active' : '')}
              title={t.desc}
              onClick={() => setTerraform(terraform === t.key ? null : t.key)}
            >
              <span className="terra-ico">{t.icon}</span>
              <span className="terra-name">{t.name}</span>
              {Object.keys(t.cost).length > 0
                ? <Cost cost={t.cost} res={ui.res} />
                : <span className="cost free">ingyen</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- kijelolés kartya */

function SelectionCard({ game, ui, sel, onCommand, terraform, setTerraform }) {
  const single = sel.length === 1 ? sel[0] : null;

  if (!single) {
    return (
      <div className="selcard">
        <div className="sel-multi">
          {sel.slice(0, 32).map((s) => (
            <button
              key={s.id}
              className={'mini p' + s.player}
              title={s.name}
              onClick={() => { game.selection.clear(); game.selection.add(s.id); onCommand(); }}
            >
              <span>{s.icon}</span>
              <i style={{ width: (s.hp / Math.max(1, s.maxHp)) * 100 + '%' }} />
            </button>
          ))}
          {sel.length > 32 && <div className="more">+{sel.length - 32}</div>}
        </div>
      </div>
    );
  }

  if (single.kind === 'node') {
    return (
      <div className="selcard">
        <div className="sel-head">
          <div className="portrait node">{RESOURCE_ICON[single.res]}</div>
          <div className="sel-title">
            <b>{single.name}</b>
            <span className="muted">{RESOURCE_LABEL[single.res]} lelőhely</span>
          </div>
        </div>
        <Bar pct={single.amount / single.maxAmount} label={`${single.amount} / ${single.maxAmount}`} color="#7dbf5a" />
      </div>
    );
  }

  if (single.kind === 'unit') {
    return <UnitCard u={single} ui={ui} terraform={terraform} setTerraform={setTerraform} />;
  }
  return <BuildingCard b={single} game={game} ui={ui} onCommand={onCommand} />;
}

function UnitCard({ u, ui, terraform, setTerraform }) {
  const next = xpToNext(u.xp);
  return (
    <div className="selcard">
      <div className="sel-head">
        <div className={'portrait p' + u.player}>{u.icon}</div>
        <div className="sel-title">
          <b>{u.name}</b>
          <Stars level={u.level} max={MAX_LEVEL} />
          {!u.mine && <span className="tag enemy">Ellenség</span>}
        </div>
      </div>
      <Bar pct={u.hp / u.maxHp} label={`${u.hp} / ${u.maxHp} ÉP`} />
      {next
        ? <Bar pct={next.pct} label={`Tapasztalat ${Math.floor(u.xp)} / ${next.to}`} color="#63b6ff" thin />
        : <div className="sub gold">Maximális szint</div>}
      <div className="sub">{u.task}{u.job ? ` · ${u.job}` : ''}</div>
      {u.carry && (
        <div className="sub">
          Cipel: {RESOURCE_ICON[u.carry.res]} {u.carry.amount}{u.carry.cap ? `/${u.carry.cap}` : ''}
        </div>
      )}

      {u.terraformer && u.mine && (
        <div className="sub">Parancsot a <b>Tereprendezés</b> menüből adhatsz (N).</div>
      )}
    </div>
  );
}

function BuildingCard({ b, game, ui, onCommand }) {
  const ent = game.entities.get(b.id);
  const mine = !!b.mine;
  return (
    <div className="selcard wide">
      <div className="sel-head">
        <div className={'portrait p' + b.player}>{b.icon}</div>
        <div className="sel-title">
          <b>{b.name}</b>
          <Stars level={b.level} max={b.maxLevel} />
          {!b.mine && <span className="tag enemy">Ellenség</span>}
        </div>
      </div>

      <Bar pct={b.hp / b.maxHp} label={`${b.hp} / ${b.maxHp} ÉP`} />
      {!b.built && <Bar pct={b.progress} label={`Építés ${Math.floor(b.progress * 100)}%`} color="#f4c542" />}
      {b.upgrading && (
        <Bar pct={b.upgrading.pct} label={`Fejlesztés ${b.upgrading.toLevel}. szintre ${Math.floor(b.upgrading.pct * 100)}%`} color="#ffd75e" />
      )}

      {b.warning && <div className="sub warn">⚠ {b.warning}</div>}
      {b.noFood && <div className="sub warn">⚠ Nincs élelem új lakoshoz</div>}
      {b.popBlocked && <div className="sub warn">⚠ Betelt a katonai létszám</div>}

      {mine && b.built && (
        <>
          {b.workers !== null && (
            <div className="row-line">
              <span className="label">Dolgozók</span>
              <div className="stepper">
                <button onClick={() => { game.setWorkerTarget(ent, ent.desiredWorkers - 1); onCommand(); }}>−</button>
                <span>{b.workers}/{b.desiredWorkers}</span>
                <button onClick={() => { game.setWorkerTarget(ent, ent.desiredWorkers + 1); onCommand(); }}>+</button>
              </div>
              <span className="muted">max {b.maxWorkers}</span>
            </div>
          )}

          {b.tax !== null && (
            <>
              <div className="row-line">
                <span className="label">Adó</span>
                <b className="gold">💰 {b.tax}/{b.taxCap}</b>
                <span className="muted">Lakos: {b.houseCitizens}/{b.houseCitizenCap}</span>
              </div>
              <div className="jobs">
                <span className="label">Munka</span>
                <button
                  className={'job' + (!b.job ? ' active' : '')}
                  title="A lakók automatikusan a legközelebbi szabad helyre mennek"
                  onClick={() => { game.setHouseJob(ent, null); onCommand(); }}
                >Auto</button>
                {WORKPLACES.map((t) => {
                  const def = BUILDINGS[t];
                  const exists = game.buildings.some((x) => x.player === game.humanPlayer && x.built && x.type === t);
                  return (
                    <button
                      key={t}
                      className={'job' + (b.job === t ? ' active' : '') + (exists ? '' : ' disabled')}
                      title={exists ? `${def.name} — ide küldi a ház lakóit` : `Nincs ${def.name}`}
                      onClick={() => { if (exists) { game.setHouseJob(ent, t); onCommand(); } }}
                    >{def.icon}</button>
                  );
                })}
              </div>
              {b.residents && b.residents.length > 0 && (
                <div className="residents">
                  <div className="res-head">
                    Lakók ({b.residents.length}) — hangulat {moodOf(b.happiness).icon} {moodOf(b.happiness).label}
                  </div>
                  {b.residents.map((r) => (
                    <div className="resident" key={r.id}>
                      <div className="r-line">
                        <span className="r-mood" title={r.moodLabel}>{r.mood}</span>
                        <b className="r-name">
                          {r.job ? `${r.jobIcon || ''} ${r.job}`.trim() : 'Munka nélkül'}
                        </b>
                        <span className="r-lv">{r.level}. szint</span>
                        <span className="r-needs" title="Teljesült igények">
                          {r.needs.map((n) => (
                            <i key={n.key} className={n.ok ? 'ok' : 'no'}
                               title={`${n.label}: ${n.ok ? 'rendben' : n.wish}`}>
                              {n.icon}
                            </i>
                          ))}
                        </span>
                      </div>

                      <div className="r-line">
                        <select
                          className={'r-pick' + (r.jobPref ? ' set' : '')}
                          value={r.jobPref || r.jobType || ''}
                          title={r.jobPref
                            ? 'Erre a lakosra külön parancsot adtál'
                            : 'Ez a lakos magától keres munkát'}
                          onChange={(e) => { game.setCitizenJob(r.id, e.target.value || null); onCommand(); }}
                        >
                          <option value="">💤 Magától keres munkát</option>
                          {WORKPLACES.map((t2) => {
                            const d2 = BUILDINGS[t2];
                            const exists = game.buildings.some(
                              (x) => x.player === game.humanPlayer && x.built && x.type === t2,
                            );
                            return (
                              <option key={t2} value={t2} disabled={!exists}>
                                {d2.icon} {d2.name}{exists ? '' : ' (nincs)'}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="r-wish" title={r.wish}>{r.wish}</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {b.farmland && (
            <>
              {b.crop ? (
                <>
                  <div className="row-line">
                    <span className="label">Vetés</span>
                    <b>{b.cropIcon} {b.cropName}</b>
                    <span className="muted">{b.ready ? 'aratásra kész' : `${Math.floor(b.growth * 100)}%`}</span>
                  </div>
                  {b.ready ? (
                    <button
                      className="act harvest"
                      title="Elküldi a legközelebbi embert aratni (a hőssel jobbklikk is működik)"
                      onClick={() => { game.harvestField(ent, heroId(game)); onCommand(); }}
                    >
                      <span className="act-ico">{b.cropIcon}</span>
                      <span className="act-name">Learatom</span>
                    </button>
                  ) : (
                    <Bar pct={b.growth} label="Érik" color="#8fd07a" thin />
                  )}
                </>
              ) : (
                <>
                  <div className="sub">Üres föld — vess bele magot:</div>
                  <div className="train-row">
                    {Object.values(CROPS).map((c) => {
                      const have = Math.floor(ui.res[c.seed]);
                      return (
                        <button
                          key={c.key}
                          className={'act' + (have > 0 ? '' : ' disabled')}
                          title={`${c.desc} (van ${have} mag)`}
                          onClick={() => { game.plantField(ent, c.key); onCommand(); }}
                        >
                          <span className="act-ico">{c.icon}</span>
                          <span className="act-name">{c.name}</span>
                          <span className="recipe">
                            <span>🌱{have}</span>
                            <b>{Math.round(c.time / 60 * 10) / 10} perc</b>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="row-line">
                    <span className="muted">
                      Üres földek: {ui.fields.empty} / {ui.fields.total}
                    </span>
                    {Object.values(CROPS).map((c) => (
                      <button
                        key={c.key}
                        className="job"
                        title={`Minden üres földbe ${c.name.toLowerCase()}`}
                        onClick={() => { game.plantAll(0, c.key); onCommand(); }}
                      >{c.icon} mind</button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {b.recipes && (
            <>
              <div className="row-line">
                <span className="label">Gyártósor</span>
                <div className="slots">
                  {Array.from({ length: b.maxSlots }, (_, i) => {
                    const item = b.craftQueue[i];
                    const locked = i >= b.slots;
                    if (locked) {
                      const next = i === b.slots;
                      return (
                        <button
                          key={i}
                          className={'slot-box locked' + (next ? ' next' : '')}
                          title={next ? 'Gyártóhely feloldása (ingyenes)' : `A ${i + 1}. hely előbb a korábbiakat igényli`}
                          onClick={() => { if (next) { game.unlockSlot(ent); onCommand(); } }}
                        >{next ? '＋' : '🔒'}</button>
                      );
                    }
                    if (!item) {
                      return <div key={i} className="slot-box empty" title="Üres gyártóhely">·</div>;
                    }
                    return (
                      <button
                        key={i}
                        className="slot-box full"
                        title={`${item.name} — kattints a törléshez`}
                        onClick={() => { game.cancelCraft(ent, i); onCommand(); }}
                      >
                        <span>{item.icon}</span>
                        <i style={{ width: item.pct * 100 + '%' }} />
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="train-row">
                {b.recipes.map((r) => {
                  const afford = canAfford(ui.res, r.in);
                  const full = b.craftQueue.length >= b.slots;
                  return (
                    <button
                      key={r.key}
                      className={'act' + (afford && !full ? '' : ' disabled')}
                      title={full ? 'Nincs szabad gyártóhely' : `${r.name}: ${Object.entries(r.in).map(([k, v]) => v + ' ' + RESOURCE_LABEL[k]).join(' + ')} → ${r.amount} ${RESOURCE_LABEL[r.out]}`}
                      onClick={() => { game.queueCraft(ent, r.key); onCommand(); }}
                    >
                      <span className="act-ico">{r.icon}</span>
                      <span className="act-name">{r.name}</span>
                      <span className="recipe">
                        <Cost cost={r.in} res={ui.res} />
                        <b>→ {RESOURCE_ICON[r.out]}{r.amount}</b>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {b.trains && (
            <div className="train-row">
              {b.trains.map((t) => {
                const def = UNITS[t];
                const afford = canAfford(ui.res, def.cost);
                return (
                  <button
                    key={t}
                    className={'act' + (afford ? '' : ' disabled')}
                    onClick={() => { game.train(ent, t); onCommand(); }}
                    title={def.desc}
                  >
                    <span className="act-ico">{def.icon}</span>
                    <span className="act-name">{def.name}</span>
                    <Cost cost={def.cost} res={ui.res} />
                  </button>
                );
              })}
            </div>
          )}

          {b.queue.length > 0 && (
            <div className="queue">
              {b.queue.map((q, i) => (
                <button
                  key={i}
                  className="qitem"
                  title="Törlés (visszakapod az árát)"
                  onClick={() => { game.cancelTrain(ent, i); onCommand(); }}
                >
                  <span>{UNITS[q.type].icon}</span>
                  <i style={{ width: q.pct * 100 + '%' }} />
                </button>
              ))}
            </div>
          )}

          {b.upgradeCost && !b.upgrading && (
            <button
              className={'upgrade' + (canAfford(ui.res, b.upgradeCost) ? '' : ' disabled')}
              onClick={() => { game.startUpgrade(ent); onCommand(); }}
            >
              <span>▲ Fejlesztés {b.level + 1}. szintre</span>
              <Cost cost={b.upgradeCost} res={ui.res} />
            </button>
          )}
          {b.upgrading && (
            <button className="upgrade cancel" onClick={() => { game.cancelUpgrade(ent); onCommand(); }}>
              Fejlesztés megszakítása
            </button>
          )}
        </>
      )}

      {b.desc && <div className="sub desc">{b.desc}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ elemek */

function Stars({ level, max }) {
  return (
    <span className="stars" title={`${level}. szint`}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < level ? 'on' : ''}>★</i>
      ))}
    </span>
  );
}

function Bar({ pct, label, color, thin }) {
  return (
    <div className={'bar' + (thin ? ' thin' : '')}>
      <i style={{ width: Math.max(0, Math.min(1, pct)) * 100 + '%', background: color || barColor(pct) }} />
      <span>{label}</span>
    </div>
  );
}

function barColor(pct) {
  return pct > 0.6 ? '#5ed46a' : pct > 0.3 ? '#f0c341' : '#f05a4a';
}

function Cost({ cost, res }) {
  return (
    <span className="cost">
      {Object.entries(cost || {}).map(([k, v]) => (
        <span key={k} className={res[k] < v ? 'lack' : ''}>{RESOURCE_ICON[k]}{v}</span>
      ))}
    </span>
  );
}

// Miert nem lehet most ezt epiteni? null = epitheto.
function buildBlockReason(type, def, ui) {
  if (type === 'townhall') {
    return ui.hasTownhall ? 'Csak egy Városháza lehet.' : null;
  }
  if (!ui.hasTownhall) return 'Előbb a Városházát kell felépítened (ingyenes).';
  if (def.needsHall && ui.hallLevel < def.needsHall) {
    return `Ehhez ${def.needsHall}. szintű Városháza kell.`;
  }
  if (def.farmland && ui.fields.used >= ui.fields.cap) {
    const nx = ui.village.nextUnlock;
    return nx
      ? `Elfogytak a parcelláid (${ui.fields.cap}). A ${nx.level}. falu-szinten lesz ${nx.slots}.`
      : `Elérted a parcella-korlátot (${ui.fields.cap}).`;
  }
  const missing = missingText(def.cost, ui.res);
  if (missing) return 'Nincs elég nyersanyagod — ' + missing;
  return null;
}

// Van-e barmi, amire futja? (a fejleci tippen mulik)
function nothingAffordable(ui) {
  return BUILD_MENU.every((type) => {
    const def = BUILDINGS[type];
    if (type === 'townhall') return true;
    if (def.farmland) return ui.fields.used >= ui.fields.cap;
    return !canAfford(ui.res, def.cost);
  });
}

// "Nincs elég fa (60 kell, van 12)" — hogy ne kelljen kitalálni, mi hiányzik
function missingText(cost, res) {
  const lack = Object.entries(cost || {}).filter(([k, v]) => res[k] < v);
  if (!lack.length) return null;
  return lack
    .map(([k, v]) => `${RESOURCE_LABEL[k]}: ${v} kell, van ${Math.floor(res[k])}`)
    .join(' · ');
}

function canAfford(res, cost) {
  return Object.entries(cost || {}).every(([k, v]) => res[k] >= v);
}

function formatTime(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* ------------------------------------------------------------- cél-panel */

// Az útmutató kint marad, amíg magadtól el nem rejted (× vagy a dobozra
// kattintva). Ha új feladat jön, újra megjelenik, hogy ne maradj le róla.
function Objective({ objective }) {
  const [shown, setShown] = useState(true);
  const text = (objective.title || '') + ' ' + (objective.hint || '');

  useEffect(() => { setShown(true); }, [text]);

  if (!shown) {
    return (
      <button
        className="objective peek"
        title={objective.title}
        onClick={() => setShown(true)}
      >◈</button>
    );
  }

  return (
    <div className="objective">
      <div className="obj-head">
        <span className="obj-mark">◈</span>
        <span>{objective.title}</span>
        <button className="obj-close" title={t('common.close')} onClick={() => setShown(false)}>×</button>
      </div>
      <div className="obj-hint">{objective.hint}</div>
    </div>
  );
}
