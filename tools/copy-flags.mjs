// A react-flagpack a `/flags/<meret>/<kod>.svg` utvonalrol tolti a zaszlokat,
// vagyis a fajloknak a public mappaban kell lenniuk. A csomag mind a ~250
// orszagot hozza; nekunk csak az a par kell, amilyen nyelvunk van — azokat
// masoljuk at, hogy ne hizlaljuk feleslegesen a buildet.
//
// Fut magatol a `npm run dev` es a `npm run build` elott.

import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const from = join(root, 'node_modules', 'react-flagpack', 'dist', 'flags');
const to = join(root, 'public', 'flags');

// amilyen nyelvek vannak a jatekban (i18n/index.js LANGUAGES)
const CODES = ['GBR', 'HUN'];
const SIZES = ['s', 'm', 'l'];

if (!existsSync(from)) {
  console.log('zaszlok: a react-flagpack nincs telepitve, kihagyom');
  process.exit(0);
}

let n = 0;
for (const size of SIZES) {
  const dir = join(to, size);
  mkdirSync(dir, { recursive: true });
  for (const code of CODES) {
    const src = join(from, size, `${code}.svg`);
    if (!existsSync(src)) {
      console.warn(`zaszlok: nincs ilyen fajl: ${size}/${code}.svg`);
      continue;
    }
    copyFileSync(src, join(dir, `${code}.svg`));
    n++;
  }
}

console.log(`zaszlok: ${n} fajl -> public/flags/`);
