// Vegigneézi a public/assets mappat, es keszit egy manifest.json-t, hogy a
// jatek tudja, milyen kepek allnak rendelkezesre.
//
// Futtatas:  npm run assets     (a dev es a build elott automatikusan lefut)
//
// Osztalyozas a fajlnevben levo meret alapjan:
//   - nagy, negyzetes kep (>= 64x64)  -> talaj-textura
//   - kisebb kep                      -> novenyi disz (fucsomo, bokor)
// A `buildings/` almappa kulon kezelodik (epulet-sprite-ok).

import { readdirSync, statSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..', 'public', 'assets');

// Ezek a nevek SPRITE-ok (lelohely-kepek), nem talaj es nem disz — nehogy a
// `tree.png` fucsomokent szetszoródjon a palyan vagy talajtexturava valjon.
const SPRITE_NAMES = new Set([
  'tree', 'stone', 'berry', 'deer', 'gold', 'ore',
  'fa', 'ko', 'bogyo', 'vad', 'arany', 'erc',
]);

const ground = [];
const decor = [];

for (const name of readdirSync(dir)) {
  if (!name.toLowerCase().endsWith('.png')) continue;
  if (SPRITE_NAMES.has(name.toLowerCase().replace(/\.png$/, ''))) continue;
  const full = join(dir, name);
  if (statSync(full).isDirectory()) continue;

  const m = name.match(/(\d+)x(\d+)\.png$/i);
  let w = 0, h = 0;
  if (m) { w = +m[1]; h = +m[2]; }

  if (w >= 64 && h >= 64) ground.push({ file: name, w, h });
  else decor.push({ file: name, w: w || 32, h: h || 32 });
}

const manifest = { ground, decor };
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
console.log(`assets: ${ground.length} talaj-textura, ${decor.length} dísz -> public/assets/manifest.json`);
