# Settleville — böngészős telepes-stratégia

Egyetlen **Hőssel** indulsz egy **előre legenerált**, 144×144 mezős világban.
Ő gyűjti az első nyersanyagot és lerakja a Városházát; onnantól a település
magától él: a Házakban lakosok nőnek fel, a termelő épületekben dolgoznak és
tapasztalatot szereznek, a Katonák pedig adót szednek és védik a várost.

Hay Day-szerű izometrikus nézet, Settlers-szerű gazdaság. React + Vite keretben
fut, de a játékmotor tiszta JavaScript: procedurális pályagenerálás, saját
canvas-renderer, A\* útkeresés és gazdasági szimuláció.

**A játék régiókban zajlik** — kell hozzá a játékszerver és egy **fiók**. Egy
**régió** öt telekből álló közös világ: kiválasztod a telkedet, és ott építed
fel a faludat. A haverod faluját akkor is meg tudod nézni, ha ő épp egy másik
régióban van — de látogatóként **semmit nem tudsz megváltoztatni**.

A felület **magyarul és angolul** is megy, a nyelvválasztó a bejelentkező
képernyőn és a régiókezelőben is ott van.

## Indítás

```bash
npm install
npm run dev      # fejlesztői szerver, magától megnyitja a böngészőt
npm run build    # éles build a dist/ mappába
npm run preview  # a buildelt változat kipróbálása
npm run server   # játékszerver a közös menetekhez (ws://localhost:8787)
```

A szerver nélkül nincs játék: indítsd el a `npm run server`-t egy külön
ablakban, mielőtt megnyitod a böngészőt. Egy régiót magadnak is alapíthatsz, ha
egyedül szeretnél építkezni — csak a másik négy telek marad üresen.

### Szerver és adatbázis

**A falud az adatbázisba mentődik**, és onnan is töltődik vissza — a böngésző
tárolója csak tartalék arra az esetre, ha a szerver épp nem elérhető. Add meg a
MySQL adatait a `server/.env`-ben (`server/.env.example` alapján):

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=kiralysagok
```

Az adatbázist, a táblákat és a későbbi oszlopokat a szerver magától létrehozza.
Ha a MySQL nem érhető el, a szerver nem áll meg — memóriában folytatja, és ezt ki
is írja.

Négy tábla van:

| tábla | mit tárol |
| --- | --- |
| `users` | fiókok: név, e-mail, jelszó-lenyomat, nyelv |
| `user_tokens` | belépési jegyek — eszközönként egy, így több gépen is bent maradhatsz |
| `sessions` | régiók: név, világmag, nyilvános-e, alapító |
| `villages` | telkenként a falu — `snap` a látogatóknak, `save` a teljes játékállapot |

## A játék működése

### 1. A Hős
Egyedül vele indulsz, és ő az **alapértelmezett kijelölés** — nem lehet
„elveszíteni". Jobb klikk egy fára, sziklára, aranyércre vagy vadra, és azonnal
a készletedbe termel (nem kell hordania). Ő épít is, harcol is, és szintet lép.
Ha elesik, a Városházán éled újra.

### 2. Városháza — ingyenes
Ez jelöli ki a település helyét. Ide jár be az adó, itt képzed a katonákat, és
ez adja az első raktárhelyet. Fejlesztve nagyobb katonai létszámot és új
egységeket (Íjász, Lovag) nyit meg.

### 3. Raktárkapacitás
Minden nyersanyagból csak korlátozott mennyiség fér el (alapból 120). A
Városháza +200-at ad, a **Raktár** +250/+450/+750-et szintenként. Ha megtelik,
a fölösleg elvész — érdemes időben raktárt építeni.

### 4. Házak és lakosok
Egy Ház annyi lakost tart el, ahányadik szinten van: **1. szint 1 lakos,
2. szint 2, 3. szint 3**. Élelemből nőnek fel, és a ház adót is termel.
**A lakosokat nem irányítod közvetlenül** — magától dolgoznak. Ehelyett:

- kattints egy **termelő épületre**, és a `−` / `+` gombbal állítsd be, hány
  lakos dolgozzon ott;
- vagy kattints egy **Házra**, és válaszd ki, milyen munkát végezzenek az ott
  lakók (Auto / Fakitermelő / Kőbánya / Vadászház / Aranybánya / Bánya).

### 5. Tereprendező (N menü)
Külön menüből veszel fel **Tereprendezőt** (40 élelem + 20 arany), és onnan adsz
neki munkát — nem kell kijelölni, a legközelebbi szabad megy el dolgozni:

| Munka | Ár | Mit csinál |
| --- | --- | --- |
| 🌱 Fa ültetése | 15 arany | Csemetét ültet, ami felnő. |
| 🪓 Fa kivágása | ingyen | Végleg eltávolítja a fát. |
| 🪨 Kő lerakása | 25 arany | Kősziklát telepít (kőforrás + útakadály). |
| ⛏️ Kő elbontása | ingyen | Felszabadítja a mezőt. |
| 🛣️ Járda építése | 3 kő + 2 arany | Aki rajta jár, **1,5×** gyorsabban halad. |
| 🚧 Kerítés építése | 8 fa + 2 arany | Elzárja a mezőt; az ellenség szétverheti. |

### 6. A birodalom határa
Építeni és terepet rendezni csak a **saját területeden** lehet: a Városháza körül
26 mező, minden további épület kiterjeszti (őrtorony 16, raktár 11, egyéb 9).
Építés közben a határ kirajzolódik a pályán. A Városházát bárhová leteheted.

### 7. Élelem és elégedettség
A lakosok esznek — ha elfogy az élelem, **éhezni kezdenek és meghalnak**
(10 másodpercenként egy). A Ház kártyáján **lakónként** látszik a hangulatuk és
hogy mire vágynak: élelem, munka, kényelmes otthon (2. szintű ház), biztonság
(katona/őrtorony a közelben) és járda a házhoz. Az elégedett lakos gyorsabban
dolgozik, és hamarabb nő fel a következő lakó.

### 8. Nappal és éjszaka
**1 játékperc = 1 valós másodperc**, vagyis egy teljes nap **24 valós perc**.
Az óra a felső sávban a falu idejét mutatja, és úgy jár, mint egy igazi — csak
hatvanszor gyorsabban.

| Napszak | Óra | Valós idő |
| --- | --- | --- |
| 🌅 Hajnal | 05:00 – 07:24 | ~2,4 perc |
| ☀️ Nappal | 07:24 – 18:26 | ~11,1 perc |
| 🌇 Alkonyat | 18:26 – 22:16 | ~3,8 perc |
| 🌙 Éjszaka | 22:16 – 05:00 | ~6,7 perc |

A játék reggel **09:19-kor** indul. Éjszaka a lakosok hazamennek aludni, és
hajnalban folytatják — ezért tart a nappal a nap több mint feléig.


### 9. Erdő és újranövés
A kivágott fa helyén **azonnal át lehet menni** — a mező felszabadul. **10 perc
múlva** ugyanott kihajt egy csemete, ami néhány másodperc alatt nő fel teljes
fává. Nem hajt ki egység alá, és nem nő vissza a település közepére (épület
körül 2 mezőn belül, illetve a kezdő tisztáson soha). A bányák és a vad
véglegesen kimerülnek — az újranövés a `NODE_TYPES` `regrow` mezőjével
állítható típusonként.

### 10. Szántóföld, vetés, aratás
A **szántóföld ingyenes**, de nem építhetsz belőle akármennyit: a **falu
szintje** szabja meg, hány parcellád lehet.

| Falu-szint | Parcella |
|---|---|
| 1. | 5 |
| 5. | 8 |
| 10. | 13 |

A falu szintje mindenből gyűlik, amit csinálsz: betakarítás, kitermelés,
építés, gyártás, új lakos. A felső sávban látod a csillagos jelvényt és a
haladást.

Minden parcellába **egy magot** vetsz, és amikor beérik, **te döntöd el, mikor
aratsz** — magától senki nem megy ki a földre:

| Növény | Érés | Termés | Visszakapott mag |
|---|---|---|---|
| 🌾 Búza | 1 perc | 2 | 2 |
| 🌽 Kukorica | 5 perc | 2 | 1 |

Kezdéskor **2 búzamag és 1 kukoricamag** van nálad. A búza szaporodik, a
kukorica nem — abból csak akkor lesz több, ha vigyázol rá.

Aratni így tudsz:

- kattints a beért parcellára, és nyomd meg a **Learatom** gombot,
- a hőssel **jobb klikk** a földre (ő is tud aratni),
- vagy a felső sávban a villogó 🌾 számlálóra kattintva **mindet** learatja,
  ahány emberre futja (a maradékot sorba állítja).

A termés a gyártásba megy tovább: **kenyérhez 3 búza kell**, őrölni 2 búzából
lehet, kukoricakása 2 kukoricából.

### 11. Termelő épületek
**Fakitermelő** (fa), **Kőbánya** (kő), **Vadászház** (vad + bogyó),
**Farm** (saját föld, kifogyhatatlan élelem), **Aranybánya** (aranyérc),
**Bánya** (érc). A lelőhely mellé építsd őket — a lerakásnál a szellemkép
mutatja a hatósugarat és hány lelőhely esik bele.

### 12. Üzemek és gyártósor
A feldolgozó üzemekben a lakosok **készárut** csinálnak. Kattints az üzemre, és
válaszd ki, mit gyártson — a tétel bekerül a **gyártósorba**:

| Üzem | Receptek |
| --- | --- |
| 🔥 **Kohó** | Fém (2 érc + 1 fa) · Öntvény eladása (1 fém → 30 arany) |
| 🍞 **Pékség** | Kenyér (3 élelem + 1 fa) · Kalács eladása (1 kenyér + 2 élelem → 26 arany) |
| 🧵 **Takácsműhely** | Szövet (2 élelem + 2 fa) · Ruha eladása (2 szövet → 45 arany) |
| 🍽️ **Bisztró** | Ebéd (1 kenyér → 16 arany) · Vacsora (1 kenyér + 1 szövet → 34 arany) |
| 🍷 **Étterem** | Menü (1 kenyér + 1 szövet → 45 arany) · Lakoma (2 kenyér + 1 szövet + 1 fém → 110 arany) |

Az Étteremhez **2. szintű Városháza** kell. A gyártósor alapból **2 helyes**, a
3. zárolva van — a ＋ gombbal (egyelőre ingyen) bővítheted, **legfeljebb 7-ig**.
Egy sorban lévő tételre kattintva törölheted (az alapanyag visszajár).
A Bisztró és az Étterem a környék lakóit is boldogabbá teszi (ha van szövet a
raktárban).

### 13. Katonák és adó
A Katonát a Városházán képzed, és **csak élelembe kerül**. Nem gyűjt
nyersanyagot: a házakban felgyűlt **adót** hordja be a Városházára (ez a fő
aranyforrásod), harc esetén pedig magától védekezik.

### 14. Tapasztalat és fejlesztés
Lakos, katona és a Hős is **5 szintig** fejlődik (a lakos kitermeléssel, a
katona adóval és győzelmekkel). Magasabb szint: gyorsabb munka, több élet,
nagyobb sebzés. Minden épület **3 szintre** fejleszthető — több munkahely,
gyorsabb termelés, erősebb falak.

### Az idő
A játékidő **valós ütemben telik**: nem gyorsítható és nem állítható meg. Amit
elvetettél, annyi idő alatt érik be, amennyi ki van írva — se többet, se
kevesebbet nem lehet kicsalni belőle.

## Fiók

Játszani csak bejelentkezve lehet. A regisztrációhoz **felhasználónév**,
**e-mail cím** és **jelszó** (kétszer) kell; belépni utána a névvel vagy az
e-mail címmel is tudsz.

- A jelszó **sosem kerül nyersen tárolásra**: a szerver `scrypt` lenyomatot
  készít belőle egyedi sóval, és időzítés-biztos módon hasonlítja össze.
- A belépés után kapott **jegy** a böngésződben marad, így legközelebb magától
  belépsz. Egy fiókhoz több jegy is tartozhat (telefon + gép), és a kilépés
  csak azt az egyet vonja vissza, amelyikkel épp bent vagy.
- **A telked a fiókodhoz tartozik**, nem egy begépelt névhez: más nem tudja
  elvenni azzal, hogy beírja a nevedet.
- A választott nyelv a fiókodra mentődik, így máshonnan belépve is az fogad.

## Régiók, telkek, látogatás

**A faludat mindig a te géped futtatja.** A szerver nem veszi át, nem
szimulálja és nem írja felül — csak tárolja a falud állapotát. Ezért az
épületeid akkor sem vesznek el, ha bárki kilép vagy megszakad a kapcsolata.

### Régió
Öt telekből álló közös világ, saját 5 betűs kóddal. Mindenki ugyanazt a terepet
látja, de mindenkinek megvan a maga sarka. Kétféle lehet:

- **nyilvános** — megjelenik a régiólistában, bárki beülhet egy szabad telekre,
- **privát** — nem látszik a listában, csak a kóddal lehet megnyitni.

### Telek
A régió lapján látod mind az öt telket: ki a gazdája, hányadik szinten jár,
hány lakosa van, és bent van-e éppen. **Te választod ki, melyiket foglalod el** —
a szabad telkeknél az „Ezt választom", a sajátodnál a „Belépés a faludba" gomb.

Ha kilépsz és ugyanazzal a névvel jössz vissza, a telked megvár. A **Falu
elhagyása** gomb véglegesen törli a falut, és a telek felszabadul másoknak.

### Mentés
A falud a **szerver adatbázisába** mentődik (fél percenként a teljes állapot),
és belépéskor onnan is töltődik vissza — akkor is, ha másik gépnél ülsz le. A
böngésző tárolója csak tartalék: ha a szerver épp nem elérhető, abból áll helyre,
és amelyik frissebb, az nyer.

### Látogatás
A régiókóddal bármelyik falut meg tudod nézni, **akkor is, ha a gazdája egy
másik régióban játszik**. A látogató csak nézelődik: építeni, aratni, vetni,
parancsolni nem tud — ezt a motor is visszautasítja, nemcsak a felület tiltja.

A falu látogatói képe negyedpercenként frissül, és a falu 34 mezős környékét
tartalmazza.

## Harc a szomszéddal

A régió **mind az öt faluja betöltődik a világodba**: a szomszédok legutóbbi
mentéséből felépül az ő sarkuk, és fél percenként frissül. Így egyben látod a
régiót, és a sereged oda tud menni.

Támadni a szomszéd-panel **⚔** gombjával lehet:

1. A szerver kiadja a védő faluja friss képét, és lefoglalja a rajtaütés
   idejére (ketten nem támadhatják egyszerre).
2. A faluja betöltődik hozzád, a lakosai elbújnak, a sereged megérkezik a
   falu szélére, és a csata **nálad zajlik le**, valós időben — 3 percig.
3. A végén megy a jelentés: hány százalékot romboltál, mit vittél el.
   Ha a védő bent van, azonnal megkapja és a saját világában vezeti át;
   ha nincs bent, a szerver a tárolt mentésén.

Fontos szabályok:

- **A Városháza sosem dől le.** Kiütheted, de nem vész el — egyetlen rajtaütés
  nem törölheti valakinek az egész faluját.
- **Zsákmány**: a rombolás arányában a készlet negyede vihető el. Vetőmagot
  nem lehet lopni. A mennyiséget a szerver számolja újra, hogy a támadó ne
  kérhessen többet, mint amennyi a védőnél van.
- **Pajzs**: rajtaütés után a megtámadott falu 15 percig védett.
- **Várakozás**: két saját rajtaütés között 3 percet kell várni.
- Rajtaütésen kívül a szomszéd épületei **sérthetetlenek** — nem lehet
  odasétálni és a szerver tudta nélkül verni őket.

## Irányítás

| Művelet | Billentyű / egér |
| --- | --- |
| Kijelölés | bal klikk (a lakosokat nem lehet kijelölni) · `Shift`+klikk hozzáad |
| Parancs | jobb klikk: gyűjtés a Hőssel, aratás a beért földön, mozgás, támadás |
| Építés menü | `B` · a lerakás után `Shift`-tel többet is rakhatsz |
| Tereprendezés | `N` · válassz munkát, majd kattints a saját területeden |
| Építés | `B` a menü, majd kattints a pályára · `R` forgatja az épületet |
| Kamera | `W A S D` vagy nyilak · középső egérgomb húzás · minimap kattintás |
| Nagyítás | egérgörgő |
| Hős | `F1` · teljes sereg: `Ctrl`+`A` |
| Támadó menet | `X` (a kurzor helyére) |
| Ugrás a bázisra | `Szóköz` (riasztásnál a támadás helyére) |
| Figyelmet igénylő épület | `.` |
| Csoportok | `Ctrl`+`1-9` mentés, `1-9` előhívás |
| Egyéb | `Esc` mégse — az idő valós ütemben telik, nem gyorsítható és nem állítható meg |

## Felépítés

```
src/
  main.jsx            React belépési pont
  App.jsx             képernyők (fiók, régiók, játék, látogatás), mentés, hálózat
  i18n/
    index.js          nyelvváltás, t() a felület szövegeihez
    hu.js, en.js      a felület szótárai
    content.js        a játék tartalma (épületnevek, leírások) nyelvenként
  ui/
    Auth.jsx          regisztráció, belépés, nyelvválasztó
    Lobby.jsx         régiókezelő: régiólista, telekválasztás, látogatás
  net/
    client.js         WebSocket kapcsolat a szerverrel
    bridge.js         a falu közzététele, látogató-világ készítése
    save.js           a saját falu helyi mentése (localStorage)
  game/
    snapshot.js       a világ állapotának mentése/visszatöltése
server/
  index.mjs           menetek, falvak, látogatás
  store.mjs           tárolás: memória vagy MySQL
  styles.css          teljes felület stílusa
  game/
    constants.js      MINDEN balansz-érték: egységek, épületek, szintek, árak
    rng.js            determinisztikus véletlen
    world.js          pályagenerálás: zaj, terep, lelőhelyek, kezdőhely-keresés
    pathfinding.js    A* + útvonal-simítás
    game.js           motor: entitások, munka, adó, harc, fejlesztés
    ai.js             ellenfél AI (hős → város → gazdaság → sereg)
    renderer.js       canvas rajzolás
  ui/
    GameView.jsx      vászon, kamera, egér/billentyű kezelés
    Hud.jsx           felső sáv, cél-panel, kijelölés-kártya, építés-paletta
    Minimap.jsx       áttekintő térkép a teljes pályáról
```

A megjelenítés **izometrikus** (2:1, mint a Hay Day-ben): a rács 45 fokkal el van
forgatva, a mezők rombuszok, az épületek pedig valódi izo-dobozok — két látható
oldalfal, sátortető, saját ház-színek, tetőn a típusjelvény és a tulajdonos
zászlaja. A logika közben végig egyszerű négyzetrácson fut, csak a vetítés
izometrikus (`isoX` / `isoY` / `unIso` a [constants.js](src/game/constants.js)
fájlban). A nézet fix, nem állítható.

A React csak a HUD-ot rajzolja (10 Hz), a szimuláció és a canvas-render ettől
függetlenül fut 60 FPS-en. A játékállapot a böngésző konzoljából elérhető
`window.__game` néven.

### A pálya
Minden játék elején **egyben legenerálódik** a teljes 144×144 mezős pálya
(seed alapján, ~12 ms): tavak, partok, erdők, bányák, bogyósok és vad. A két
település a pálya átellenes negyedébe kerül, mindkettő garantáltan szárazföldre
és ugyanolyan kezdőcsomaggal (fa, kő, arany, élelem a közelben). A minimap a
teljes pályát mutatja.

### Saját képek a tájhoz
A `public/assets/` mappába tett PNG-ket a játék automatikusan felhasználja:
a **nagy, négyzetes képek (≥64×64) fűtextúrák** lesznek (egybefüggő gyepszőnyeg),
a **kisebbek pedig növényi díszek** (fűcsomó, virág, gomba), amiket a motor
ritkásan szétszór a füvön. Új kép bemásolása után futtasd:

```bash
npm run assets     # (a npm run dev és a build előtt automatikusan lefut)
```

### Saját (AI-val készült) épületképek
A `public/assets/buildings/` mappába bedobott PNG-t a játék automatikusan a
rajzolt épület helyett használja (`house.png`, `townhall.png`, …), a hiányzókra
marad a beépített rajz — így egyesével cserélheted őket. A méret-, nézőpont- és
prompt-recept a mappában lévő
[OLVASSEL.md](public/assets/buildings/OLVASSEL.md) fájlban van.

### Beragadás elleni védelem
Sűrűn beépített faluban előfordulhat, hogy valaki olyan „zsebbe" kerül, ahonnan
nem vezet út. A motor ezt magától kezeli: minden egységet figyel egy őrző, és ha
5 másodpercig áll úgy, hogy mennie kellene, fokozatosan beavatkozik —
① újratervezi az utat, ② kivágja az útban álló fát/sziklát, ③ végül átlépteti a
legközelebbi elérhető mezőre. Ezen felül a kimerült körzetű termelő épületek
elengedik a dolgozóikat (új munkát keresnek), az elérhetetlen házakat az
adószedő egy percig kihagyja, és aki nem talál haza éjszakára, a szabad ég alatt
alszik el.

### Hangolás
Szinte minden szám a [`src/game/constants.js`](src/game/constants.js) fájlban
van: egységek, épületek, szintek, árak, raktárkapacitás, XP-táblák, és a
`MAP_SIZE` (pályaméret). Az ellenfél üteme az [`src/game/ai.js`](src/game/ai.js)
`DIFFICULTY` táblájában állítható.

## Mi jöhet még

Köd (fog of war), több ellenfél, mentés/betöltés, hangok, kereskedelem,
út-építés (Settlers-féle szállítási láncok), pályaméret-választó a főmenüben,
mobil érintésvezérlés.
