// A public/assets mappaba tett kepek betoltese.
//
// A nagy, negyzetes kepek talaj-texturak. Ezeket atlagszin alapjan
// besoroljuk (fu / homok / fold), es MINDEN azonos tipusu mezo UGYANAZT a
// texturat kapja — igy egybefuggo a talaj, nem lesz belole sakktabla.
// A kisebb kepek novenyi diszek, azokat szorjuk szet a fuvon.

const state = {
  ready: false,
  ground: [],                       // minden betoltott talaj-textura
  byKind: { grass: null, sand: null, dirt: null },
  decor: [],
  version: 0,
};

let started = false;

function baseUrl() {
  return (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// Egy kep atlagszine (kis mintavetellel)
function averageColor(img) {
  const cv = document.createElement('canvas');
  cv.width = 8;
  cv.height = 8;
  const x = cv.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, 8, 8);
  const d = x.getImageData(0, 0, 8, 8).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 40) continue;
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
  }
  if (!n) return { r: 0, g: 0, b: 0 };
  return { r: r / n, g: g / n, b: b / n };
}

// Besorolas: fu (zold), homok (vilagos, fakó), fold (olivas/barnas)
function classify(c) {
  const green = c.g - c.r;
  const bright = (c.r + c.g + c.b) / 3;
  if (green > 22) return 'grass';
  if (bright > 175 && c.b > 120) return 'sand';
  return 'dirt';
}

export function initAssets() {
  if (started || typeof Image === 'undefined') return;
  started = true;
  const base = baseUrl();
  fetch(`${base}assets/manifest.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then(async (manifest) => {
      if (!manifest) return;

      for (const item of manifest.ground || []) {
        const img = await loadImage(`${base}assets/${item.file}`);
        if (!img) continue;
        state.ground.push(img);
        const kind = classify(averageColor(img));
        // tipusonkent az ELSO talalatot hasznaljuk mindenhol
        if (!state.byKind[kind]) state.byKind[kind] = img;
      }
      for (const item of manifest.decor || []) {
        const img = await loadImage(`${base}assets/${item.file}`);
        if (img) state.decor.push(img);
      }
      state.ready = state.ground.length > 0 || state.decor.length > 0;
      state.version++;
    })
    .catch(() => {});
}

export function groundTexture(kind) { return state.byKind[kind] || null; }
export function groundTextures() { return state.ground; }
export function decorImages() { return state.decor; }
export function assetVersion() { return state.version; }
