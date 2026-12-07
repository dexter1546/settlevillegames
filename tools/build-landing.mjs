// A landing oldal osszeallitasa.
//
// A `landing/template.html` a forras. A jatek sajat epuletkepeit BEAGYAZZUK
// data-URI-kent, hogy a kesz `landing/index.html` egyetlen onallo fajl legyen:
// barhova kiteheto, es akkor is mukodik, ha nincs mellette a public mappa.
//
// Futtatas:  npm run landing      (ujra kell futtatni, ha kepet cserelsz)

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const src = join(root, 'landing', 'template.html');
// index.html = amit a webre kiteszel (teljes dokumentum)
// artifact.html = a kozzetetelhez (torzs-toredek, a publikalas maga csomagolja)
const out = join(root, 'landing', 'index.html');
const fragment = join(root, 'landing', 'artifact.html');
const dir = join(root, 'public', 'assets', 'buildings');

// A landing animacio szereploi. A bal oldal a kepnev, a jobb az, aminek a
// jatekban is szamit — a `tree.png` a Fakitermelo, a `stone.png` a Kobanya.
const SPRITES = [
  ['townhall', 'vh'],
  ['house', 'house'],
  ['storehouse', 'storage'],
  ['hunter', 'huntinghouse'],
  ['lumberjack', 'tree'],
  ['quarry', 'stone'],
  ['field', 'field'],
];

const parts = [];
let bytes = 0;

// A logo a projekt gyokereben van, es a lap fokent ezt mutatja.
const logoPath = join(root, 'logo.png');
if (existsSync(logoPath)) {
  const buf = readFileSync(logoPath);
  bytes += buf.length;
  parts.push(
    `  logo: { w: ${buf.readUInt32BE(16)}, h: ${buf.readUInt32BE(20)}, `
    + `src: "data:image/png;base64,${buf.toString('base64')}" }`,
  );
} else {
  console.warn('landing: nincs logo.png a projekt gyökerében');
}

for (const [key, file] of SPRITES) {
  const path = join(dir, `${file}.png`);
  if (!existsSync(path)) {
    console.warn(`landing: hiányzik ${file}.png — ${key} kimarad`);
    continue;
  }
  const buf = readFileSync(path);
  bytes += buf.length;
  // meret a PNG fejlecbol, hogy a rajzolo ne varjon a betoltesre
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  parts.push(
    `  ${key}: { w: ${w}, h: ${h}, src: "data:image/png;base64,${buf.toString('base64')}" }`,
  );
}

const block = `var SPRITE_DATA = {\n${parts.join(',\n')}\n};`;

let html = readFileSync(src, 'utf8');
if (!html.includes('/*__SPRITES__*/')) {
  console.error('landing: a sablonban nincs /*__SPRITES__*/ jelölés — nem tudom hova tenni a képeket');
  process.exit(1);
}
html = html.replace('/*__SPRITES__*/', block);
writeFileSync(fragment, html, 'utf8');

// A webre kitehető változat: teljes dokumentum, doctype-pal és lang-gal.
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Settleville — coming soon.">
<meta property="og:title" content="Settleville">
<meta property="og:description" content="Coming soon — the best game in the world.">
<meta property="og:type" content="website">
</head>
<body>
${html}
</body>
</html>
`;
writeFileSync(out, page, 'utf8');

console.log(
  `landing: ${parts.length} kép beágyazva (${(bytes / 1024).toFixed(0)} kB kép, `
  + `${(Buffer.byteLength(html) / 1024).toFixed(0)} kB)`,
);
console.log('  landing/index.html   — EZT tedd ki a webre (teljes oldal)');
console.log('  landing/artifact.html — csak a közzétételhez (törzs-töredék)');
