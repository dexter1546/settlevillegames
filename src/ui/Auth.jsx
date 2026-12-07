import { useState, useEffect, useRef } from 'react';
import Flag from 'react-flagpack';
import 'react-flagpack/dist/style.css';
import { t, getLang, setLang, LANGUAGES } from '../i18n/index.js';

// Regisztracio es belepes.
//
// A fiok neve egyben a falud gazdaja is: a telkedet a fiokod tartja, nem egy
// begepelt nev. A jelszo sosem hagyja el nyersen a gepedet — a szerver
// scrypt-lenyomatot tarol belole.

const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{2,23}$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export default function Auth({ net, netStatus, error, busy, onLang }) {
  const [mode, setMode] = useState('register');   // register | login
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState(false);
  const nameRef = useRef(null);

  useEffect(() => { if (nameRef.current) nameRef.current.focus(); }, [mode]);

  const online = netStatus === 'online';
  const isNew = mode === 'register';

  const nameOk = isNew ? NAME_RE.test(name.trim()) : name.trim().length > 0;
  const emailOk = !isNew || EMAIL_RE.test(email.trim());
  const passOk = pass.length >= 6;
  const matchOk = !isNew || pass === pass2;
  const canSend = online && !busy && nameOk && emailOk && passOk && matchOk;

  const problem = () => {
    if (!name.trim()) return t('auth.err.needName');
    if (!nameOk) return t('auth.err.badName');
    if (isNew && !email.trim()) return t('auth.err.needEmail');
    if (!emailOk) return t('auth.err.badEmail');
    if (!passOk) return t('auth.err.shortPassword');
    if (!matchOk) return t('auth.err.passwordMismatch');
    return null;
  };

  const submit = (e) => {
    if (e) e.preventDefault();
    setTouched(true);
    if (!canSend) return;
    if (isNew) net.register(name.trim(), email.trim(), pass, pass2, getLang());
    else net.login(name.trim(), pass);
  };

  const statusText = t('net.' + (['offline', 'connecting', 'online', 'error'].includes(netStatus)
    ? netStatus : 'offline'));

  return (
    <div className="gate">
      <div className="gate-card">

        {/* ----------------------------------------------------- bal oldal */}
        <aside className="gate-brand">
          <div className="brand-top">
            <h1>{t('app.title')}</h1>
            <p>{t('auth.lead')}</p>
          </div>

          <VillageArt />

          <ul className="brand-points">
            <li><span className="bp-ico">🌾</span><span>{t('auth.point.farm')}</span></li>
            <li><span className="bp-ico">🏘️</span><span>{t('auth.point.region')}</span></li>
            <li><span className="bp-ico">⚔️</span><span>{t('auth.point.raid')}</span></li>
          </ul>

          <LangPicker onLang={onLang} />
        </aside>

        {/* ---------------------------------------------------- jobb oldal */}
        <section className="gate-form">
          <div className="gate-head">
            <div className="tabs slim">
              <button
                className={'tab' + (isNew ? ' active' : '')}
                onClick={() => { setMode('register'); setTouched(false); }}
              >{t('auth.register')}</button>
              <button
                className={'tab' + (!isNew ? ' active' : '')}
                onClick={() => { setMode('login'); setTouched(false); }}
              >{t('auth.login')}</button>
            </div>
            <span className={'conn ' + netStatus} title={statusText}>
              <i /> {statusText}
            </span>
          </div>

          {!online && (
            <div className="serverhint">
              {t('net.startServer', { cmd: '' })}<code>npm run server</code>
            </div>
          )}

          <form className="auth-form" onSubmit={submit}>
            <label className="field">
              <span>{isNew ? t('auth.username') : t('auth.loginName')}</span>
              <input
                ref={nameRef}
                value={name}
                maxLength={190}
                autoComplete="username"
                placeholder={t('auth.usernamePlaceholder')}
                onChange={(e) => setName(e.target.value)}
              />
              {isNew && (
                <em className={'field-note' + (touched && !nameOk ? ' bad' : '')}>
                  {t('auth.usernameHint')}
                </em>
              )}
            </label>

            {isNew && (
              <label className="field">
                <span>{t('auth.email')}</span>
                <input
                  type="email"
                  value={email}
                  maxLength={190}
                  autoComplete="email"
                  placeholder={t('auth.emailPlaceholder')}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}

            <div className={'pass-grid' + (isNew ? ' two' : '')}>
              <label className="field">
                <span>{t('auth.password')}</span>
                <div className="pass-row">
                  <input
                    type={show ? 'text' : 'password'}
                    value={pass}
                    maxLength={200}
                    autoComplete={isNew ? 'new-password' : 'current-password'}
                    placeholder={t('auth.passwordPlaceholder')}
                    onChange={(e) => setPass(e.target.value)}
                  />
                  <button
                    type="button"
                    className="eye"
                    title={show ? t('auth.hide') : t('auth.show')}
                    onClick={() => setShow((v) => !v)}
                  >{show ? '🙈' : '👁'}</button>
                </div>
              </label>

              {isNew && (
                <label className="field">
                  <span>{t('auth.password2')}</span>
                  <input
                    type={show ? 'text' : 'password'}
                    value={pass2}
                    maxLength={200}
                    autoComplete="new-password"
                    onChange={(e) => setPass2(e.target.value)}
                  />
                </label>
              )}
            </div>

            <button className="primary big" type="submit" disabled={!canSend}>
              {busy ? t('common.moment') : (isNew ? t('auth.createAccount') : t('auth.doLogin'))}
            </button>
          </form>

          {touched && problem() && <div className="net-error soft">{problem()}</div>}
          {error && <div className="net-error">{error}</div>}

          <div className="gate-foot">
            <span className="auth-switch">
              {isNew ? t('auth.haveAccount') : t('auth.noAccount')}{' '}
              <button
                className="linkish"
                onClick={() => { setMode(isNew ? 'login' : 'register'); setTouched(false); }}
              >{isNew ? t('auth.goLogin') : t('auth.goRegister')}</button>
            </span>
            <span className="privacy">🔒 {t('auth.privacy')}</span>
          </div>
        </section>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- falurajz */

// Kis izometrikus falu a belepo kepernyore. Sajat SVG: nem kell hozza kep,
// es ugyanazt a 2:1-es vetuletet hasznalja, mint maga a jatek.
function VillageArt() {
  // egy mezo felszelessege 22, felmagassaga 11 — mint a jatekban
  const tile = (cx, cy) => `${cx},${cy - 11} ${cx + 22},${cy} ${cx},${cy + 11} ${cx - 22},${cy}`;
  const grass = [
    [160, 74], [138, 85], [182, 85], [116, 96], [160, 96],
    [204, 96], [138, 107], [182, 107], [160, 118],
  ];

  return (
    <svg className="village-art" viewBox="0 0 320 150" role="img" aria-hidden="true">
      <defs>
        <linearGradient id="gRoof" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e0714f" />
          <stop offset="1" stopColor="#b8492f" />
        </linearGradient>
        <radialGradient id="gGlow" cx="50%" cy="45%" r="55%">
          <stop offset="0" stopColor="rgba(255,225,150,0.20)" />
          <stop offset="1" stopColor="rgba(255,225,150,0)" />
        </radialGradient>
      </defs>

      <rect x="0" y="0" width="320" height="150" fill="url(#gGlow)" />

      {/* fűmezők */}
      {grass.map(([cx, cy], i) => (
        <polygon
          key={i}
          points={tile(cx, cy)}
          fill={i % 2 ? '#6ba845' : '#75b44c'}
          stroke="rgba(30,55,25,0.35)"
          strokeWidth="1"
        />
      ))}

      {/* két bevetett szántóföld */}
      {[[138, 107], [182, 107]].map(([cx, cy], i) => (
        <g key={'f' + i}>
          <polygon points={tile(cx, cy)} fill="#8a6239" stroke="rgba(50,35,20,0.5)" strokeWidth="1" />
          {[0.3, 0.5, 0.7].map((k, j) => (
            <line
              key={j}
              x1={cx - 22 + 44 * k} y1={cy - 11 + 22 * k * 0.5 - 5}
              x2={cx - 22 + 44 * k + 12} y2={cy - 11 + 22 * k * 0.5 + 1}
              stroke="#e3c457" strokeWidth="2" strokeLinecap="round"
            />
          ))}
        </g>
      ))}

      {/* ház */}
      <g>
        <polygon points="138,74 160,85 160,61 138,50" fill="#e8d6ad" stroke="rgba(60,45,35,0.5)" strokeWidth="1" />
        <polygon points="160,85 182,74 182,50 160,61" fill="#cbb98f" stroke="rgba(60,45,35,0.5)" strokeWidth="1" />
        <polygon points="146,66 155,70.5 155,82.5 146,78" fill="#8a5a3c" />
        <polygon points="138,50 160,61 160,22" fill="url(#gRoof)" stroke="rgba(60,35,25,0.5)" strokeWidth="1" />
        <polygon points="160,61 182,50 160,22" fill="#c9553a" stroke="rgba(60,35,25,0.5)" strokeWidth="1" />
      </g>

      {/* fa */}
      <g>
        <rect x="114" y="84" width="4" height="14" rx="1.5" fill="#7a5233" />
        <circle cx="116" cy="80" r="11" fill="#4f9440" stroke="rgba(25,60,25,0.35)" strokeWidth="1" />
        <circle cx="112" cy="76" r="6" fill="#5eab4a" />
      </g>

      {/* zászló a ház csúcsán */}
      <g>
        <line x1="160" y1="22" x2="160" y2="10" stroke="#7a6a52" strokeWidth="2" />
        <polygon points="160,10 176,14 160,18" fill="#f2c14e" />
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------ nyelvválasztó */

export function LangPicker({ onLang, compact }) {
  const cur = getLang();
  return (
    <div className={'lang-picker' + (compact ? ' compact' : '')} title={t('lang.label')}>
      {LANGUAGES.map((l) => (
        <button
          key={l.key}
          className={'lang' + (cur === l.key ? ' active' : '')}
          onClick={() => { setLang(l.key); if (onLang) onLang(l.key); }}
        >
          <Flag code={l.code} size="s" hasBorderRadius hasBorder={false} />
          {!compact && <span className="lang-name">{l.name}</span>}
        </button>
      ))}
    </div>
  );
}
