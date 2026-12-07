# Épület-képek (AI-val vagy kézzel)

Ide kerülnek az épületek képei. Ha egy fájl létezik, a játék azt rajzolja a
beépített (kódból rajzolt) doboz helyett. Ami hiányzik, az marad rajzolt —
így egyesével is cserélheted őket.

## Fájlnevek

| Fájl | Épület | Alaprajz |
| --- | --- | --- |
| `townhall.png` | Városháza | 3×3 |
| `house.png` | Ház | 2×2 |
| `storehouse.png` | Raktár | 2×2 |
| `lumberjack.png` | Fakitermelő | 2×2 |
| `quarry.png` | Kőbánya | 2×2 |
| `hunter.png` | Vadászház | 2×2 |
| `field.png` | Szántóföld | 1×1 |
| `goldmine.png` | Aranybánya | 2×2 |
| `tower.png` | Őrtorony | 2×2 |
| `fence.png` | Kerítés | 1×1 |
| `mine.png` | Bánya | 2×2 |
| `smelter.png` | Kohó | 2×2 |
| `bakery.png` | Pékség | 2×2 |
| `loom.png` | Takácsműhely | 2×2 |
| `bistro.png` | Bisztró | 2×2 |
| `restaurant.png` | Étterem | 2×2 |

A magyar és a rövidített neveket is elfogadja, szóval nem kell átnevezned:

| Amit írhatsz | Melyik épület |
| --- | --- |
| `vh.png`, `varoshaza.png` | Városháza |
| `storage.png`, `raktar.png` | Raktár |
| `haz.png` | Ház |
| `tree.png`, `fa.png`, `fakitermelo.png` | Fakitermelő |
| `stone.png`, `ko.png`, `kobanya.png` | Kőbánya |
| `vadaszhaz.png`, `banya.png`, `aranybanya.png` | Vadászház, Bánya, Aranybánya |
| `koho.png`, `pekseg.png`, `takacs.png` | Kohó, Pékség, Takácsműhely |
| `bisztro.png`, `etterem.png`, `ortorony.png` | Bisztró, Étterem, Őrtorony |

## Lelőhelyek (fa, szikla, bogyó, vad, érc)

Ezeknek is adhatsz saját képet, de **kizárólag az `assets/nodes/` mappába** —
ide, az `assets/buildings/`-ba ne, mert itt a `tree.png` és a `stone.png` az
épületek (Fakitermelő, Kőbánya) képe:

| Fájl | Mi |
| --- | --- |
| `tree.png` | Fa |
| `stone.png` | Kőszikla |
| `berry.png` | Bogyós bokor |
| `deer.png` | Vad |
| `gold.png` | Aranyérc |
| `ore.png` | Érctelep |

A kép **alja** itt is a mező közepéhez igazodik. A fa alapból másfél mező
széles, a szikla és az érc kb. egy mezőnyi.

Szintenkénti változat (nem kötelező): `house_2.png`, `house_3.png` stb.

## Követelmények

- **PNG, átlátszó háttérrel** (nincs fű, nincs talaj, nincs árnyék — az árnyékot
  a játék rajzolja).
- **Méret:** 512×512 minden épülethez bőven elég (a játék a méret arányában
  kicsinyíti: egy 2×2-es épület kb. 134 px széles a képernyőn 100%-os
  nagyításnál). Négyzet alakú kép a legegyszerűbb.
- **Nézőpont:** **izometrikus, 2:1** (mint a játék kamerája és a Hay Day) —
  a ház sarka nézzen a képernyő alja felé, két oldalfal látszódjon. Ne szemből,
  és ne pontosan felülről.
- **Fény:** bal felülről érkezzen — a játékban az árnyékok jobbra-lefelé esnek.
- **Vágás:** a kép **alja legyen az épület talpa**, mert a játék az alsó élét
  illeszti a telek aljához. Fölötte lehet üres hely (torony, kémény).
- **Stílus:** végig ugyanaz mindegyik épületnél, különben csúnyán keveredik.

## Jó AI-prompt (angolul a legjobb)

```
isometric game asset, medieval <ÉPÜLET>, true 2:1 isometric projection,
45 degree rotation, corner facing viewer, two walls visible, centered,
transparent background, no ground, no shadow, soft light from the upper left,
bright cartoon style like Hay Day, vibrant saturated colors, clean edges, game asset
```

Az `<ÉPÜLET>` helyére például:

- `town hall with columns and a bell tower` — Városháza
- `small wooden cottage with thatched roof` — Ház
- `wooden storage barn with crates` — Raktár
- `lumberjack hut with logs and an axe` — Fakitermelő
- `stone quarry hut with pickaxes and rocks` — Kőbánya
- `hunter's lodge with antlers and pelts` — Vadászház
- `farmhouse with a small wheat field` — Farm
- `gold mine entrance with wooden supports and ore carts` — Aranybánya
- `stone watchtower with wooden roof` — Őrtorony
- `wooden palisade fence segment` — Kerítés

**Negatív prompt** (Stable Diffusion / Leonardo):
`background, ground, grass, shadow, text, watermark, people, blurry, photo, frame`

## Hogy egységes legyen a stílus

1. **Egy képen generáld mindet:** „a sheet of 6 medieval building game assets,
   same art style, same camera angle, evenly spaced, plain magenta background",
   utána vágd szét. Ez adja a legegységesebb eredményt.
2. Vagy tartsd meg ugyanazt a **seedet** és a stílus-leírást minden képnél.
3. Midjourney-ben: `--sref <az első kép URL-je>` a stílus átvételéhez.
4. ChatGPT / DALL·E: „ugyanebben a stílusban, ugyanezzel a kameraállással kérem
   a következő épületet".

## Háttér eltávolítása

- **remove.bg** vagy **Photopea** (ingyenes, böngészős) — varázspálca + törlés.
- **rembg** (parancssor): `pip install rembg` majd `rembg i be.png ki.png`.
- Photoshop: „Háttér eltávolítása" gomb.
- Tipp: ha a modell nem tud átlátszó hátteret, kérj **egyszínű lila/zöld hátteret**
  (`plain magenta background`), azt utána egy kattintással ki lehet vágni.

## Kipróbálás

Tedd be a fájlt, és frissítsd a böngészőt (a fejlesztői szerver magától újratölt).
Ha nem jelenik meg, nézd meg a konzolban: `import('/src/game/sprites.js').then(m => m.spriteStatus())`
— megmutatja, melyik kép töltődött be és melyik hiányzik.
