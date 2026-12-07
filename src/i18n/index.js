// Nyelvkezeles.
//
// Ket resze van:
//   * a FELULET szovegei — `t('kulcs')` adja vissza a valasztott nyelven,
//   * a JATEK TARTALMA (epuletnevek, leirasok, nyersanyagok) — ezeket nem
//     szedjuk szet a kodban, hanem nyelvvaltaskor ravetjuk a constants.js
//     objektumaira (`applyContent`). Igy minden `def.name` es `def.desc`
//     magatol a jo nyelven jelenik meg.

import { hu } from './hu.js';
import { en } from './en.js';
import { applyContent } from './content.js';

// Az elso az alapertelmezett nyelv.
export const LANGUAGES = [
  { key: 'en', name: 'English', code: 'GBR' },
  { key: 'hu', name: 'Magyar', code: 'HUN' },
];

export const DEFAULT_LANG = 'en';

const DICT = { hu, en };
const STORE_KEY = 'kiralysagok:nyelv';
const listeners = new Set();

// A jatek alapertelmezetten ANGOL. A bongeszo nyelvet szandekosan nem
// nezzuk: aki mast szeretne, a nyelvvalasztoval allitja at, es onnantol
// megjegyezzuk (a fiokjahoz is elmentjuk).
function detect() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved && DICT[saved]) return saved;
  } catch (e) { /* mindegy */ }
  return DEFAULT_LANG;
}

let current = detect();
applyContent(current);

export function getLang() { return current; }

export function setLang(lang) {
  if (!DICT[lang] || lang === current) return current;
  current = lang;
  try { localStorage.setItem(STORE_KEY, lang); } catch (e) { /* mindegy */ }
  applyContent(lang);
  for (const fn of listeners) fn(lang);
  return current;
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// `t('menu.play')` — ha valamelyik nyelvbol hianyzik a kulcs, az angol ugrik
// be, vegso esetben maga a kulcs. Igy sosem lesz ures felirat.
export function t(key, vars) {
  let s = DICT[current][key];
  if (s == null) s = en[key];
  if (s == null) return key;
  if (vars) {
    for (const k in vars) s = s.split('{' + k + '}').join(String(vars[k]));
  }
  return s;
}

export { applyContent };
