// A SAJAT falud helyi mentese.
//
// A falud a te gepeden el: minden fel percben lementjuk a bongeszo taroloba,
// es inditaskor onnan toltjuk vissza. A szerverre kerulo kep csak arra jo,
// hogy masok megnezhessek — a jatekod nem fugg tole, es senki nem irhatja
// felul a sajat falud allapotat.

import { snapshot, applySnapshot } from '../game/snapshot.js';
import { t } from '../i18n/index.js';

const PREFIX = 'kiralysagok:falu:';

// A kulcsban benne van a FIOK is. Enelkul ket fiok ugyanabban a bongeszoben
// egymas mentesere ult ra: ha az elso elhagyta a telket es a masodik kapta
// meg ugyanazt a slotot, a masodik az elso falujat toltotte vissza — idegen
// hossel, idegen keszlettel.
export function saveKey(session, slot, owner) {
  return PREFIX + (owner || 'ismeretlen') + '@' + (session || 'nincs') + ':' + (slot ?? 0);
}

// A fiok nelkuli, regi kulcs — csak elvandorlashoz olvassuk.
function legacyKey(session, slot) {
  return PREFIX + (session || 'nincs') + ':' + (slot ?? 0);
}

export function saveVillage(game, session, slot, owner = game.playerName) {
  if (typeof localStorage === 'undefined' || game.readOnly) return false;
  try {
    const data = {
      at: Date.now(),
      seed: game.seed,
      players: game.playerCount,
      slot: slot ?? game.humanPlayer,
      snap: snapshot(game, { terrain: true, nodes: true }),
    };
    localStorage.setItem(saveKey(session, slot, owner), JSON.stringify(data));
    try { localStorage.removeItem(legacyKey(session, slot)); } catch (e) { /* mindegy */ }
    return true;
  } catch (e) {
    // tele a tarolo — a jatek ettol meg megy tovabb
    return false;
  }
}

// `allowLegacy`: csak akkor igaz, ha a SZERVER megerositette, hogy ezen a
// telken a te falud all. Olyankor a fiok nelkuli regi mentes biztosan a tied.
export function loadSave(session, slot, owner, allowLegacy = false) {
  if (typeof localStorage === 'undefined') return null;
  try {
    let raw = localStorage.getItem(saveKey(session, slot, owner));
    if (!raw && allowLegacy) raw = localStorage.getItem(legacyKey(session, slot));
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && data.snap ? data : null;
  } catch (e) {
    return null;
  }
}

export function dropSave(session, slot, owner) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(saveKey(session, slot, owner));
    localStorage.removeItem(legacyKey(session, slot));
  } catch (e) { /* mindegy */ }
}

// A mentett allapot ravetele egy friss vilagra
export function restoreInto(game, data) {
  if (!data || !data.snap) return false;
  return applySnapshot(game, data.snap);
}

// Emberi ido: "3 perce", "2 napja"
export function agoText(ts) {
  if (!ts) return t('ago.unknown');
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return t('ago.now');
  const m = Math.round(s / 60);
  if (m < 60) return t('ago.min', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t('ago.hour', { n: h });
  return t('ago.day', { n: Math.round(h / 24) });
}
