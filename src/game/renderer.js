import {
  TILE_W, VIEW, isoX, isoY, unIso,
  TERRAIN, BUILDINGS, SPROUT_TIME, TERRAFORM,
} from './constants.js';
import { buildingSprite, nodeSprite } from './sprites.js';
import { CROPS } from './constants.js';
import { initAssets, groundTexture, decorImages, assetVersion } from './assets.js';

// Ez alatt a nagyitas alatt nem rajzolunk fu-diszeket: par pixel lenne
// beloluk, viszont mezonkent egy skalazott kep — ez a legdragabb resz.
const DECOR_MIN_ZOOM = 0.6;

// Izometrikus canvas-renderer: a racs 45 fokkal elforgatva, rombusz mezokkel,
// az epuletek valodi izo-dobozkent (ket oldalfal + tetolap) rajzolodnak.

const half = () => TILE_W / 2;                       // fel mezoszelesseg
const halfH = () => (TILE_W * VIEW.pitch) / 2;       // fel mezomagassag

// Vilagos, telitett paletta (Hay Day-szeru)
// Mekkora legyen a sajat lelohely-kep a mezohoz kepest (1 = egy mezo szeles)
const NODE_SCALE = {
  tree: 1.5, stone: 1.15, berry: 0.95, deer: 1.0, gold: 1.15, ore: 1.15,
};

const GRASS = ['#79c44d', '#7cc750', '#76c14a', '#7fca53'];
const DIRT = ['#c2a172', '#bd9c6d'];
const SAND = ['#eddfae', '#e9daa6'];
const WATER = ['#54b0e4', '#59b6ea'];
const PATH = ['#e0d3ae', '#dccda5'];

const WALL_H = {
  townhall: 42, house: 28, storehouse: 26, lumberjack: 26, quarry: 24,
  hunter: 26, field: 0, goldmine: 26, mine: 26, smelter: 34, bakery: 28,
  loom: 26, bistro: 28, restaurant: 38, tower: 58, fence: 20,
};

// Epuletek sajat szinei (nem a jatekos szine) — a tulajdonost a zaszlo jelzi
const STYLE = {
  townhall:   { wall: '#f2e3c0', roof: '#c0553f' },
  house:      { wall: '#f6e2bb', roof: '#d15f47' },
  storehouse: { wall: '#d8a86b', roof: '#8d5c34' },
  lumberjack: { wall: '#cf9a5f', roof: '#7e5c33' },
  quarry:     { wall: '#d3d2cb', roof: '#7d7d78' },
  hunter:     { wall: '#c9945f', roof: '#557040' },
  field:      { wall: '#ecd9a2', roof: '#e0b954' },
  goldmine:   { wall: '#c8bda8', roof: '#6f6656' },
  tower:      { wall: '#dcdcd6', roof: '#5f6f80' },
  mine:       { wall: '#b3aca0', roof: '#4f4a42' },
  smelter:    { wall: '#c9b6a3', roof: '#8a4a3a' },
  bakery:     { wall: '#f4e2c2', roof: '#c98a4b' },
  loom:       { wall: '#e8dcc8', roof: '#7a6aa8' },
  bistro:     { wall: '#f6e6cc', roof: '#3f8f6f' },
  restaurant: { wall: '#f7ead2', roof: '#8f3f5f' },
};

export class Renderer {
  constructor(game, canvas) {
    this.g = game;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.vw = 0;
    this.vh = 0;
    this.tiles = null;
    this.tilePitch = 0;
    this.assetVer = -1;
    initAssets();          // fu-texturak es diszek betoltese a hatterben
  }

  resize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.dpr = dpr;
    this.vw = w;
    this.vh = h;
  }

  screenToWorld(sx, sy) {
    const cam = this.g.camera;
    return unIso(sx / cam.zoom + cam.x, sy / cam.zoom + cam.y);
  }

  worldToScreen(wx, wy) {
    const cam = this.g.camera;
    return { x: (isoX(wx, wy) - cam.x) * cam.zoom, y: (isoY(wx, wy) - cam.y) * cam.zoom };
  }

  // ------------------------------------------------- mezo-kepek elokeszitese

  buildTileSprites() {
    const w = TILE_W, h = TILE_W * VIEW.pitch;

    // rombusz alaku mezo egy szinbol vagy egy texturabol
    const makeTile = (color, img, extra) => {
      const cv = document.createElement('canvas');
      cv.width = w + 2;
      cv.height = h + 2;
      const x = cv.getContext('2d');
      x.translate(1, 1);
      x.beginPath();
      x.moveTo(w / 2, 0);
      x.lineTo(w, h / 2);
      x.lineTo(w / 2, h);
      x.lineTo(0, h / 2);
      x.closePath();
      if (img) {
        x.save();
        x.clip();
        const scale = Math.max(w / img.width, h / img.height) * 1.05;
        const dw = img.width * scale, dh = img.height * scale;
        x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        x.restore();
      } else {
        x.fillStyle = color;
        x.fill();
        if (extra) extra(x, w, h);
      }
      return cv;
    };

    this.tiles = {
      sand: [makeTile(SAND[0], groundTexture('sand'))],
      dirt: [makeTile(DIRT[0], groundTexture('dirt'))],
      water: [
        makeTile(WATER[0], null, (x, w2, h2) => {
          x.fillStyle = 'rgba(255,255,255,0.18)';
          x.fillRect(w2 * 0.30, h2 * 0.45, 14, 2);
          x.fillRect(w2 * 0.52, h2 * 0.68, 10, 2);
        }),
        makeTile(WATER[1], null, (x, w2, h2) => {
          x.fillStyle = 'rgba(255,255,255,0.16)';
          x.fillRect(w2 * 0.36, h2 * 0.55, 12, 2);
        }),
      ],
      path: [makeTile(PATH[0], null, (x, w2, h2) => {
        x.fillStyle = 'rgba(0,0,0,0.09)';
        x.fillRect(w2 * 0.3, h2 * 0.35, 10, 5);
        x.fillRect(w2 * 0.52, h2 * 0.6, 12, 6);
      })],
    };
    this.tilePitch = VIEW.pitch;
    this.assetVer = assetVersion();
    this.grassPattern = null;
  }

  // A fu egyetlen texturabol keszul, a vilaghoz igazitva ismetelve —
  // igy sehol nincs mezohatar vagy szinugras.
  buildGrassPattern(ctx) {
    const img = groundTexture('grass');
    if (!img) { this.grassPattern = null; return; }
    const cell = 96;
    const cv = document.createElement('canvas');
    cv.width = cell * 2;
    cv.height = cell * 2;
    const x = cv.getContext('2d');
    // 2x2-ben ugyanaz a kep, tukrozve -> nincs lathato varrat
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        x.save();
        x.translate(j * cell + (j ? cell : 0), i * cell + (i ? cell : 0));
        x.scale(j ? -1 : 1, i ? -1 : 1);
        x.drawImage(img, 0, 0, cell, cell);
        x.restore();
      }
    }
    this.grassPattern = ctx.createPattern(cv, 'repeat');
  }

  // ------------------------------------------------------------------ render

  render(view) {
    const g = this.g;
    const ctx = this.ctx;
    const cam = g.camera;
    if (!this.tiles || this.tilePitch !== VIEW.pitch || this.assetVer !== assetVersion()) this.buildTileSprites();

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // Nem torlunk: a drawTerrain elso dolga atlathatatlan zolddel kifesteni
    // az egesz kepet, szoval a torles is, es a lenti masodik zold kitoltes is
    // felesleges teljes kepernyonyi munka volt kepkockankent.
    ctx.save();
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    const viewW = this.vw / cam.zoom;
    const viewH = this.vh / cam.zoom;
    const x0 = cam.x, y0 = cam.y, x1 = cam.x + viewW, y1 = cam.y + viewH;

    this.drawTerrain(ctx, x0, y0, x1, y1);

    const inView = (e, pad = 3) => {
      const px = isoX(e.x, e.y), py = isoY(e.x, e.y);
      return px > x0 - pad * TILE_W && px < x1 + pad * TILE_W
        && py > y0 - 140 && py < y1 + pad * TILE_W;
    };

    for (const id of g.selection) {
      const e = g.entities.get(id);
      if (e && e.kind === 'building' && e.def.work && !e.def.work.self) {
        this.groundCircle(ctx, e.x, e.y, e.def.work.radius, 'rgba(255,255,255,0.30)', true);
      }
      if (e && e.kind === 'building' && e.rally) this.drawRally(ctx, e);
    }

    const drawList = [];
    for (const n of g.nodes) if (inView(n)) drawList.push(n);
    for (const b of g.buildings) if (inView(b, b.size + 2)) drawList.push(b);
    for (const u of g.units) if (!u.inside && inView(u)) drawList.push(u);
    // izometrikus melyseg: minel nagyobb (x + y), annal elorebb van
    drawList.sort((a, b) => {
      const da = a.x + a.y + (a.kind === 'building' ? a.size * 0.5 : 0);
      const db = b.x + b.y + (b.kind === 'building' ? b.size * 0.5 : 0);
      return da - db;
    });

    for (const e of drawList) this.drawShadow(ctx, e);
    for (const e of drawList) {
      if (e.kind === 'node') this.drawNode(ctx, e);
      else if (e.kind === 'building') this.drawBuilding(ctx, e);
      else this.drawUnit(ctx, e);
    }

    for (const p of g.projectiles) {
      const a = { x: isoX(p.x, p.y), y: isoY(p.x, p.y) - 20 };
      const b = { x: isoX(p.sx, p.sy), y: isoY(p.sx, p.sy) - 20 };
      const dx = a.x - b.x, dy = a.y - b.y;
      const len = Math.hypot(dx, dy) || 1;
      ctx.strokeStyle = '#ffe9a8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x - (dx / len) * 14, a.y - (dy / len) * 14);
      ctx.stroke();
    }

    this.drawNight(ctx, x0, y0, viewW, viewH, inView);

    for (const e of g.effects) this.drawEffect(ctx, e);
    if (view.placement || view.terraform) this.drawTerritory(ctx);
    if (view.placement) this.drawPlacement(ctx, view.placement);
    if (view.terraform) this.drawTerraGhost(ctx, view.terraform);

    ctx.restore();

    if (view.dragRect) {
      const r = view.dragRect;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
  }

  // ------------------------------------------------------------------ terep

  drawTerrain(ctx, x0, y0, x1, y1) {
    const g = this.g;
    const w = TILE_W, h = TILE_W * VIEW.pitch;
    const hw = w / 2, hh = h / 2;

    // a kepernyo negy sarkabol kiszamoljuk, mely mezok lehetnek lathatok
    const corners = [unIso(x0, y0), unIso(x1, y0), unIso(x0, y1), unIso(x1, y1)];
    const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))) - 1);
    const maxX = Math.min(g.size - 1, Math.ceil(Math.max(...corners.map((c) => c.x))) + 1);
    const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))) - 1);
    const maxY = Math.min(g.size - 1, Math.ceil(Math.max(...corners.map((c) => c.y))) + 3);

    // egybefuggo fu: egyetlen textura, tukrozve ismetelve (varrat nelkul)
    ctx.fillStyle = '#79c44d';
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    if (this.grassPattern === null) this.buildGrassPattern(ctx);
    if (this.grassPattern) {
      ctx.fillStyle = this.grassPattern;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }

    // Kizoomolva egy disz par pixel — ott nem rajzoljuk ki. Kozeliben ez a
    // legdragabb resz (skalazott kep mezonkent), tavolrol pedig nem latszik.
    const decor = g.camera.zoom >= DECOR_MIN_ZOOM ? decorImages() : null;
    const decorN = decor ? decor.length : 0;
    const pathT = this.tiles.path, waterT = this.tiles.water;
    const sandT = this.tiles.sand, dirtT = this.tiles.dirt;

    for (let ty = minY; ty <= maxY; ty++) {
      // Egy sorban a kepernyore eso tx-tartomany zart kepletbol jon, nem
      // mezonkenti probalgatasbol:
      //   px = (tx - ty) * hw - hw      py = (tx + ty) * hh
      const loX = ty + (x0 - hw) / hw;
      const hiX = ty + (x1 + hw) / hw;
      const loY = (y0 - h) / hh - ty;
      const hiY = y1 / hh - ty;
      const from = Math.max(minX, Math.ceil(Math.max(loX, loY)));
      const to = Math.min(maxX, Math.floor(Math.min(hiX, hiY)));

      for (let tx = from; tx <= to; tx++) {
        const px = (tx - ty) * hw - hw;
        const py = (tx + ty) * hh;

        // EGY chunk-kereses mezonkent. Korabban hat volt: hasPath, terrainAt,
        // majd a diszeknel megegyszer mindketto plusz a foglaltsag.
        const c = g.chunkAt(tx, ty);
        const i = g.localIdx(tx, ty);
        const isPath = c.path[i] === 1;
        const t = c.terrain[i];

        const hash = Math.abs((tx * 73856093) ^ (ty * 19349663));
        let img = null;
        if (isPath) img = pathT[hash % pathT.length];
        else if (t === TERRAIN.WATER) img = waterT[hash % waterT.length];
        else if (t === TERRAIN.SAND) img = sandT[hash % sandT.length];
        else if (t === TERRAIN.DIRT) img = dirtT[hash % dirtT.length];
        // fu: nem rajzolunk kulon mezot, az egyseges hatter adja
        if (img) ctx.drawImage(img, px - 1, py - 1);

        // novenyi diszek: mezonkent determinisztikusan, ritkasan
        if (decorN && !isPath && t === TERRAIN.GRASS && c.occ[i] === 0
            && (hash % 1000) < 50) {
          const img2 = decor[hash % decorN];
          const scale = 0.40 + (hash % 6) * 0.03;
          const dw = img2.width * scale, dh = img2.height * scale;
          const ox = ((hash >> 3) % 14) - 7;
          const oy = ((hash >> 7) % 8) - 4;
          ctx.drawImage(img2, px + hw - dw / 2 + ox, py + hh - dh + 6 + oy, dw, dh);
        }
      }
    }
  }

  // ------------------------------------------------------ segedek (izo alak)

  // rombusz alapu terulet (mezokben megadott meret)
  diamond(ctx, wx, wy, size = 1) {
    const n = { x: isoX(wx, wy), y: isoY(wx, wy) };
    const e = { x: isoX(wx + size, wy), y: isoY(wx + size, wy) };
    const s = { x: isoX(wx + size, wy + size), y: isoY(wx + size, wy + size) };
    const w2 = { x: isoX(wx, wy + size), y: isoY(wx, wy + size) };
    ctx.beginPath();
    ctx.moveTo(n.x, n.y);
    ctx.lineTo(e.x, e.y);
    ctx.lineTo(s.x, s.y);
    ctx.lineTo(w2.x, w2.y);
    ctx.closePath();
    return { n, e, s, w: w2 };
  }

  // talajra fektetett kor (izoban ellipszis)
  groundCircle(ctx, wx, wy, r, color, dashed) {
    const rx = r * Math.SQRT2 * half();
    const ry = r * Math.SQRT2 * halfH();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    if (dashed) ctx.setLineDash([9, 8]);
    ctx.beginPath();
    ctx.ellipse(isoX(wx, wy), isoY(wx, wy), rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (dashed) ctx.setLineDash([]);
  }

  drawShadow(ctx, e) {
    const x = isoX(e.x, e.y), y = isoY(e.x, e.y);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    if (e.kind === 'building') {
      const r = e.size * 0.6;
      ctx.ellipse(x + 6, y + 4, r * half(), r * halfH(), 0, 0, Math.PI * 2);
    } else if (e.kind === 'node') {
      ctx.ellipse(x + 4, y + 3, 15, 8, 0, 0, Math.PI * 2);
    } else {
      ctx.ellipse(x + 3, y + 2, e.radius * TILE_W * 0.75, e.radius * TILE_W * 0.75 * VIEW.pitch, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  // ------------------------------------------------------------ lelohelyek

  drawNode(ctx, n) {
    const x = isoX(n.x, n.y), y = isoY(n.x, n.y);
    const selected = this.g.selection.has(n.id);

    if (n.sprout !== undefined) {
      const k = (this.g.time - n.sprout) / SPROUT_TIME;
      if (k >= 1) n.sprout = undefined;
      else {
        const scale = 0.3 + 0.7 * Math.max(0, k);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale, scale);
        ctx.translate(-x, -y);
        this.drawNodeBody(ctx, n, x, y);
        ctx.restore();
        return;
      }
    }
    this.drawNodeBody(ctx, n, x, y);
    if (selected) {
      ctx.strokeStyle = '#e9ffb0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y, 20, 20 * VIEW.pitch, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  drawNodeBody(ctx, n, x, y) {
    // Ha van hozza sajat kep, azt rajzoljuk a kodbol rajzolt forma helyett.
    // A kep ALJA a mezo kozepehez igazodik, mint az epuleteknel.
    const img = nodeSprite(n.type);
    if (img && img.width) {
      const w = TILE_W * (NODE_SCALE[n.type] || 1);
      const h = w * (img.height / img.width);
      ctx.drawImage(img, x - w / 2, y - h + TILE_W * VIEW.pitch * 0.35, w, h);
      return;
    }

    if (n.type === 'tree') {
      const shades = ['#3f9c46', '#379040', '#48a851', '#349043'];
      ctx.fillStyle = '#7d5730';
      ctx.fillRect(x - 4, y - 22, 8, 22);
      ctx.fillStyle = '#664524';
      ctx.fillRect(x + 1, y - 22, 3, 22);
      const c = shades[n.variant];
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x, y - 40, 16, 0, Math.PI * 2);
      ctx.arc(x - 11, y - 28, 12, 0, Math.PI * 2);
      ctx.arc(x + 11, y - 28, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(40, 70, 40, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(x - 6, y - 46, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      ctx.beginPath();
      ctx.arc(x + 10, y - 24, 8, 0, Math.PI * 2);
      ctx.fill();
    } else if (n.type === 'berry') {
      ctx.fillStyle = '#3c8a45';
      ctx.beginPath();
      ctx.ellipse(x, y - 10, 16, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4aa155';
      ctx.beginPath();
      ctx.ellipse(x - 4, y - 15, 9, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8446a';
      for (const [dx, dy] of [[-7, -6], [4, -13], [0, -3], [9, -5], [-9, -1]]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (n.type === 'deer') {
      ctx.fillStyle = '#a3713d';
      ctx.beginPath();
      ctx.ellipse(x, y - 14, 13, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b5824b';
      ctx.beginPath();
      ctx.arc(x + 12, y - 25, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#efe0c4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 10, y - 30); ctx.lineTo(x + 7, y - 38);
      ctx.moveTo(x + 14, y - 30); ctx.lineTo(x + 18, y - 38);
      ctx.stroke();
      ctx.strokeStyle = '#7d5730';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 7, y - 6); ctx.lineTo(x - 7, y);
      ctx.moveTo(x + 6, y - 6); ctx.lineTo(x + 6, y);
      ctx.stroke();
    } else {
      const gold = n.type === 'gold';
      const ore = n.type === 'ore';
      const topY = y - 24;
      ctx.fillStyle = ore ? '#7c6a58' : gold ? '#8b8f98' : '#9aa2ab';
      ctx.beginPath();
      ctx.moveTo(x - 20, y);
      ctx.lineTo(x - 13, topY);
      ctx.lineTo(x + 13, topY);
      ctx.lineTo(x + 20, y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = ore ? '#94806a' : gold ? '#a5aab2' : '#b6bec7';
      ctx.beginPath();
      ctx.ellipse(x, topY, 14, 14 * VIEW.pitch, 0, 0, Math.PI * 2);
      ctx.fill();
      if (ore) {
        ctx.fillStyle = '#b5651d';
        for (const [dx, dy] of [[-6, -2], [4, 2], [1, -7], [7, -4]]) {
          ctx.beginPath();
          ctx.arc(x + dx, topY + dy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (gold) {
        ctx.fillStyle = '#ffd23f';
        for (const [dx, dy] of [[-6, -3], [5, 1], [0, -8], [8, -5]]) {
          ctx.beginPath();
          ctx.arc(x + dx, topY + dy, 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.arc(x - 5, topY - 3, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // -------------------------------------------------------------- epuletek

  drawBuilding(ctx, b) {
    const g = this.g;
    const pc = g.players[b.player];
    const selected = g.selection.has(b.id);
    const wallH = (WALL_H[b.type] || 36) * (b.level > 1 ? 1 + (b.level - 1) * 0.12 : 1);

    // az alaprajz rombusz negy sarka
    const c = {
      n: { x: isoX(b.tx, b.ty), y: isoY(b.tx, b.ty) },
      e: { x: isoX(b.tx + b.size, b.ty), y: isoY(b.tx + b.size, b.ty) },
      s: { x: isoX(b.tx + b.size, b.ty + b.size), y: isoY(b.tx + b.size, b.ty + b.size) },
      w: { x: isoX(b.tx, b.ty + b.size), y: isoY(b.tx, b.ty + b.size) },
    };
    const cx = (c.n.x + c.s.x) / 2, cy = (c.n.y + c.s.y) / 2;

    if (!b.built) {
      const done = Math.min(1, b.progress);

      // az epitkezes telke
      ctx.fillStyle = 'rgba(190,165,110,0.40)';
      this.polygon(ctx, [c.n, c.e, c.s, c.w]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,115,60,0.9)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Ha van sajat kepe, ABBOL epul fel: a kep alulrol felfele bukkan elo,
      // a keszultseg aranyaban. Folotte halvanyan ott a kesz allapot, hogy
      // lasd, mi lesz belole.
      const wip = buildingSprite(b.type, b.level);
      if (wip && wip.width) {
        const sw = b.size * TILE_W * 1.05;
        const sh = sw * (wip.height / wip.width);
        const sx2 = cx - sw / 2;
        const sy2 = c.s.y - sh + 6;
        const mirrorW = (b.rot || 0) === 1 || (b.rot || 0) === 2;

        ctx.save();
        if (mirrorW) {
          ctx.translate(cx, 0);
          ctx.scale(-1, 1);
          ctx.translate(-cx, 0);
        }
        // a kesz epulet halvany korvonala
        ctx.globalAlpha = 0.16;
        ctx.drawImage(wip, sx2, sy2, sw, sh);

        // a mar elkeszult resz: alulrol felfele
        const visible = sh * done;
        if (visible > 0.5) {
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.rect(sx2 - 2, sy2 + sh - visible, sw + 4, visible);
          ctx.clip();
          ctx.drawImage(wip, sx2, sy2, sw, sh);
        }
        ctx.restore();
        ctx.globalAlpha = 1;

        // vekony "epitesi vonal" a keszultseg tetejen
        if (done > 0.02 && done < 0.99) {
          ctx.strokeStyle = 'rgba(255, 226, 150, 0.75)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx2, sy2 + sh - visible);
          ctx.lineTo(sx2 + sw, sy2 + sh - visible);
          ctx.stroke();
        }

        this.bar(ctx, cx - 26, c.n.y - 14, 52, 5, done, '#f4c542', 'rgba(0,0,0,0.55)');
        if (selected) this.selectionDiamond(ctx, c);
        return;
      }

      const hh = wallH * done;
      if (hh > 1) {
        ctx.fillStyle = shade(pc.color, -0.45);
        this.polygon(ctx, [
          { x: c.w.x, y: c.w.y }, { x: c.s.x, y: c.s.y },
          { x: c.s.x, y: c.s.y - hh }, { x: c.w.x, y: c.w.y - hh },
        ]);
        ctx.fill();
        ctx.fillStyle = shade(pc.color, -0.6);
        this.polygon(ctx, [
          { x: c.s.x, y: c.s.y }, { x: c.e.x, y: c.e.y },
          { x: c.e.x, y: c.e.y - hh }, { x: c.s.x, y: c.s.y - hh },
        ]);
        ctx.fill();
      }
      this.bar(ctx, cx - 26, c.n.y - 14, 52, 5, done, '#f4c542', 'rgba(0,0,0,0.55)');
      if (selected) this.selectionDiamond(ctx, c);
      return;
    }

    // --- szantofold: a fold maga (sajat kep vagy rajzolt), rajta a vetes
    if (b.def.farmland) {
      const soil = buildingSprite(b.type, b.level);
      if (soil && soil.width) {
        // sajat kep: a mezore illesztve, alul igazitva. Izometrikus mezonel a
        // vizszintes tukrozes forditja meg a barazdak iranyat — ez a forgatas.
        const fw = TILE_W * 1.06;
        const fh = fw * (soil.height / soil.width);
        const mirrorF = (b.rot || 0) === 1 || (b.rot || 0) === 2;
        if (mirrorF) {
          ctx.save();
          ctx.translate(cx, 0);
          ctx.scale(-1, 1);
          ctx.translate(-cx, 0);
        }
        ctx.drawImage(soil, cx - fw / 2, c.s.y - fh + 3, fw, fh);
        if (mirrorF) ctx.restore();
      } else {
        this.diamond(ctx, b.tx, b.ty, 1);
        ctx.fillStyle = b.crop ? '#8a6239' : '#9a7448';
        ctx.fill();
        ctx.strokeStyle = 'rgba(60,42,26,0.55)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // barazdak
        ctx.strokeStyle = 'rgba(0,0,0,0.14)';
        ctx.lineWidth = 1.2;
        for (let i = 1; i <= 3; i++) {
          const t = i / 4;
          ctx.beginPath();
          ctx.moveTo(c.w.x + (c.n.x - c.w.x) * t, c.w.y + (c.n.y - c.w.y) * t);
          ctx.lineTo(c.s.x + (c.e.x - c.s.x) * t, c.s.y + (c.e.y - c.s.y) * t);
          ctx.stroke();
        }
      }

      if (b.crop) {
        const cr = CROPS[b.crop];
        const k = Math.max(0.12, b.growth);
        const ripe = b.growth >= 1;
        const rows = 3, cols = 3;
        for (let i = 0; i < rows; i++) {
          for (let j = 0; j < cols; j++) {
            const fx = (i + 0.5) / rows, fy = (j + 0.5) / cols;
            const px = c.n.x + (c.w.x - c.n.x) * fx + (c.e.x - c.n.x) * fy;
            const py = c.n.y + (c.w.y - c.n.y) * fx + (c.e.y - c.n.y) * fy;
            const hgt = (b.crop === 'corn' ? 22 : 15) * k;
            ctx.strokeStyle = ripe
              ? (b.crop === 'corn' ? '#d8b13c' : '#e0c04a')
              : '#5aa245';
            ctx.lineWidth = b.crop === 'corn' ? 2.4 : 1.8;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px, py - hgt);
            ctx.stroke();
            if (ripe) {
              ctx.fillStyle = b.crop === 'corn' ? '#f2c53d' : '#f0d264';
              ctx.beginPath();
              ctx.ellipse(px, py - hgt - 2, 2.6, 4, 0, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        if (ripe) {
          // aratasra kesz jelzes
          ctx.globalAlpha = 0.6 + Math.sin(this.g.time * 4) * 0.25;
          ctx.font = '14px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cr.icon, cx, c.n.y - 16);
          ctx.textAlign = 'left';
          ctx.globalAlpha = 1;
        } else {
          this.bar(ctx, cx - 14, c.n.y - 8, 28, 3, b.growth, '#8fd07a', 'rgba(0,0,0,0.45)');
        }
      }
      if (selected) this.selectionDiamond(ctx, c);
      return;
    }

    if (b.type === 'fence') {
      ctx.strokeStyle = '#8a6238';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(c.w.x, c.w.y - 12); ctx.lineTo(c.s.x, c.s.y - 12);
      ctx.moveTo(c.s.x, c.s.y - 12); ctx.lineTo(c.e.x, c.e.y - 12);
      ctx.stroke();
      ctx.fillStyle = '#a67c47';
      for (const p of [c.w, c.s, c.e]) ctx.fillRect(p.x - 2.5, p.y - 20, 5, 20);
      if (b.hp < b.maxHp) this.bar(ctx, cx - 16, c.n.y - 12, 32, 4, b.hp / b.maxHp, hpColor(b.hp / b.maxHp), 'rgba(0,0,0,0.55)');
      if (selected) this.selectionDiamond(ctx, c);
      return;
    }

    // --- sajat kep (AI-sprite), ha van
    const sprite = buildingSprite(b.type, b.level);
    if (sprite) {
      const sw = b.size * TILE_W * 1.05;
      const sh = sw * (sprite.height / sprite.width);
      const sx2 = cx - sw / 2;
      const sy2 = c.s.y - sh + 6;
      const rot = b.rot || 0;
      const mirror = rot === 1 || rot === 2;
      if (mirror) {
        ctx.save();
        ctx.translate(cx, 0);
        ctx.scale(-1, 1);
        ctx.translate(-cx, 0);
      }
      // A szomszed epuletei ugyanugy neznek ki, mint a tieid — nincs
      // szinezes. (Korabban piros arnyalatot kaptak, `player !== 0` alapjan:
      // ez a SAJAT epuleteidet festette be, ha nem a 0. telken ultel, es a
      // fure is rafestett, ezert negyzet lett belole.)
      ctx.drawImage(sprite, sx2, sy2, sw, sh);
      if (mirror) ctx.restore();
      this.buildingOverlays(ctx, b, c, cx, sy2, selected);
      return;
    }

    // --- izo doboz: ket lathato oldalfal + magas teto, rajzolt korvonallal
    const st = STYLE[b.type] || { wall: '#e6d6b4', roof: '#b8563f' };
    const left = shade(st.wall, 0.02);     // delnyugati fal (napos)
    const right = shade(st.wall, -0.22);   // delkeleti fal (arnyekos)
    const roofC = st.roof;
    const line = 'rgba(60, 45, 35, 0.55)';

    const top = {
      n: { x: c.n.x, y: c.n.y - wallH },
      e: { x: c.e.x, y: c.e.y - wallH },
      s: { x: c.s.x, y: c.s.y - wallH },
      w: { x: c.w.x, y: c.w.y - wallH },
    };

    // falak
    ctx.fillStyle = left;
    this.polygon(ctx, [c.w, c.s, top.s, top.w]);
    ctx.fill();
    ctx.fillStyle = right;
    this.polygon(ctx, [c.s, c.e, top.e, top.s]);
    ctx.fill();

    // ajto es ablakok a falakon. Az ALLAS (rot) donti el, melyik oldalra
    // kerul az ajto — igy a rajzolt epuletek negy iranyba forgathatok.
    const doorW = 9 + b.size * 2;
    const sides = [
      { x: (c.w.x + c.s.x) / 2, y: (c.w.y + c.s.y) / 2 },   // delnyugat
      { x: (c.s.x + c.e.x) / 2, y: (c.s.y + c.e.y) / 2 },   // delkelet
      { x: (c.n.x + c.e.x) / 2, y: (c.n.y + c.e.y) / 2 },   // eszakkelet
      { x: (c.w.x + c.n.x) / 2, y: (c.w.y + c.n.y) / 2 },   // eszaknyugat
    ];
    const rotB = b.rot || 0;
    const midL = sides[rotB % 4];
    ctx.fillStyle = shade(st.roof, -0.35);
    this.polygon(ctx, [
      { x: midL.x - doorW / 2, y: midL.y + doorW / 4 },
      { x: midL.x + doorW / 2, y: midL.y - doorW / 4 },
      { x: midL.x + doorW / 2, y: midL.y - doorW / 4 - wallH * 0.55 },
      { x: midL.x - doorW / 2, y: midL.y + doorW / 4 - wallH * 0.55 },
    ]);
    ctx.fill();
    const midR = sides[(rotB + 1) % 4];
    ctx.fillStyle = 'rgba(255, 236, 180, 0.85)';
    const ww = 7;
    this.polygon(ctx, [
      { x: midR.x - ww, y: midR.y - ww / 2 - wallH * 0.45 },
      { x: midR.x + ww, y: midR.y + ww / 2 - wallH * 0.45 },
      { x: midR.x + ww, y: midR.y + ww / 2 - wallH * 0.75 },
      { x: midR.x - ww, y: midR.y - ww / 2 - wallH * 0.75 },
    ]);
    ctx.fill();

    // fal-korvonalak
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    this.polygon(ctx, [c.w, c.s, top.s, top.w]);
    ctx.stroke();
    this.polygon(ctx, [c.s, c.e, top.e, top.s]);
    ctx.stroke();

    // teto: kis tulnyulassal, hogy ne "doboz" legyen
    const ov = 5 + b.size;
    const eaves = {
      n: { x: top.n.x, y: top.n.y - ov * VIEW.pitch },
      e: { x: top.e.x + ov, y: top.e.y },
      s: { x: top.s.x, y: top.s.y + ov * VIEW.pitch },
      w: { x: top.w.x - ov, y: top.w.y },
    };
    const apex = { x: cx, y: top.n.y - (14 + b.size * 10) };

    ctx.fillStyle = shade(roofC, 0.16);
    this.polygon(ctx, [eaves.n, eaves.w, apex]);
    ctx.fill();
    ctx.fillStyle = shade(roofC, 0.04);
    this.polygon(ctx, [eaves.n, eaves.e, apex]);
    ctx.fill();
    ctx.fillStyle = shade(roofC, -0.10);
    this.polygon(ctx, [eaves.w, eaves.s, apex]);
    ctx.fill();
    ctx.fillStyle = shade(roofC, -0.24);
    this.polygon(ctx, [eaves.s, eaves.e, apex]);
    ctx.fill();

    // teto korvonal + gerincek
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.6;
    this.polygon(ctx, [eaves.n, eaves.e, eaves.s, eaves.w]);
    ctx.stroke();
    ctx.beginPath();
    for (const p2 of [eaves.n, eaves.e, eaves.s, eaves.w]) {
      ctx.moveTo(apex.x, apex.y);
      ctx.lineTo(p2.x, p2.y);
    }
    ctx.stroke();

    // tulajdonos zaszlaja a csucson
    ctx.strokeStyle = '#5f5140';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(apex.x, apex.y);
    ctx.lineTo(apex.x, apex.y - 15);
    ctx.stroke();
    ctx.fillStyle = pc.color;
    ctx.beginPath();
    ctx.moveTo(apex.x, apex.y - 15);
    ctx.lineTo(apex.x + 12, apex.y - 11.5);
    ctx.lineTo(apex.x, apex.y - 8);
    ctx.closePath();
    ctx.fill();

    // tipus-ikon diszkreten a homlokzat folott (nincs feher korong)
    ctx.font = Math.round(11 + b.size * 3) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.95;
    ctx.fillText(b.def.icon, midR.x + 1, midR.y - wallH * 0.2);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    if (b.hurtTimer > 0) {
      ctx.fillStyle = 'rgba(255,60,40,0.35)';
      this.polygon(ctx, [c.w, c.s, c.e, top.e, top.s, top.w]);
      ctx.fill();
    }

    this.buildingOverlays(ctx, b, c, cx, apex.y, selected);
  }

  // szint, dolgozok, ado, figyelmeztetes, savok
  buildingOverlays(ctx, b, c, cx, topY, selected) {
    if (b.level > 1) {
      ctx.fillStyle = '#ffd75e';
      for (let i = 0; i < b.level - 1; i++) {
        ctx.beginPath();
        ctx.arc(c.e.x - 8 - i * 8, c.e.y - 12, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (b.def.work) {
      const cap = this.g.lvl(b).workers || 0;
      for (let i = 0; i < cap; i++) {
        ctx.beginPath();
        ctx.arc(c.w.x + 8 + i * 8, c.w.y - 4, 3, 0, Math.PI * 2);
        ctx.fillStyle = i < b.workers.length ? '#bff08a' : 'rgba(0,0,0,0.40)';
        ctx.fill();
      }
    }

    if (b.type === 'house' && b.tax >= 5) {
      const tx = c.e.x - 6, ty = topY + 10;
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.arc(tx, ty, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#6b4d0d';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.floor(b.tax)), tx, ty + 0.5);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    if (b.warning || b.noFood || b.popBlocked) {
      ctx.globalAlpha = Math.sin(this.g.time * 5) * 0.25 + 0.75;
      ctx.font = '16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('❗', cx, topY - 8);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }

    // gyartosor jelzese: mi keszul eppen
    if (b.craftQueue && b.craftQueue.length) {
      const it = b.craftQueue[0];
      const r = b.def.recipes.find((x) => x.key === it.key);
      const iy = topY + 24;
      ctx.font = '15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(r ? r.icon : '?', cx, iy);
      this.bar(ctx, cx - 18, iy + 5, 36, 4, it.progress || 0, '#8fd07a', 'rgba(0,0,0,0.5)');
      if (b.craftQueue.length > 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.fillText('+' + (b.craftQueue.length - 1), cx + 26, iy);
      }
      ctx.textAlign = 'left';
    }

    const barY = topY - 22;
    if (b.upgrading) {
      this.bar(ctx, cx - 26, barY, 52, 5, b.upgrading.progress, '#ffd75e', 'rgba(0,0,0,0.55)');
    } else if (b.hp < b.maxHp) {
      this.bar(ctx, cx - 26, barY, 52, 5, b.hp / b.maxHp, hpColor(b.hp / b.maxHp), 'rgba(0,0,0,0.55)');
    }
    if (b.queue.length) {
      const q = b.queue[0];
      this.bar(ctx, cx - 26, barY - 8, 52, 4, 1 - q.timeLeft / q.total, '#5ec2ff', 'rgba(0,0,0,0.55)');
    }
    if (selected) this.selectionDiamond(ctx, c);
  }

  // -------------------------------------------------------------- egysegek

  drawUnit(ctx, u) {
    const g = this.g;
    const x = isoX(u.x, u.y), y = isoY(u.x, u.y);
    const pc = g.players[u.player];
    const selected = g.selection.has(u.id);
    const r = u.radius * TILE_W * 0.55;
    const isHero = u.type === 'hero';

    if (isHero) {
      ctx.strokeStyle = 'rgba(255,215,94,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.5, r * 1.5 * VIEW.pitch, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (selected) {
      ctx.strokeStyle = '#eaffb4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.3, r * 1.3 * VIEW.pitch, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const moving = u.path && u.pathIdx < u.path.length;
    const bob = moving ? Math.abs(Math.sin(u.anim * 9)) * 3 : (u.working ? Math.abs(Math.sin(u.anim * 7)) * 2 : 0);
    const cy = y - r * 1.4 - bob;

    ctx.save();
    ctx.translate(x, cy);

    // test (kis kabat) + korvonal
    ctx.fillStyle = u.hurtTimer > 0 ? '#ff8a7a' : (isHero ? shade(pc.color, 0.18) : pc.color);
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, r * 0.9);
    ctx.quadraticCurveTo(-r * 0.9, -r * 0.5, 0, -r * 0.75);
    ctx.quadraticCurveTo(r * 0.9, -r * 0.5, r * 0.75, r * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = isHero ? '#ffd75e' : 'rgba(45,35,30,0.55)';
    ctx.lineWidth = isHero ? 2.2 : 1.4;
    ctx.stroke();

    const fx = Math.cos(u.facing), fy = Math.sin(u.facing);
    // iranyvektor izo-vetitese
    const dvx = (fx - fy) * 0.5, dvy = (fx + fy) * 0.5 * VIEW.pitch;
    ctx.fillStyle = '#ffe0bd';
    ctx.beginPath();
    ctx.arc(dvx * r * 0.4, -r * 1.25, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(45,35,30,0.4)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.arc(dvx * r * 0.4 - r * 0.2, -r * 1.3, r * 0.55, Math.PI * 0.5, Math.PI * 1.5);
    ctx.fill();

    const swing = u.attackAnim > 0 ? 1 : (u.working ? Math.sin(u.anim * 9) * 0.5 : 0);
    if (u.type !== 'citizen' || u.working) {
      const tool = u.type === 'citizen' ? '#c99a5b'
        : u.type === 'landscaper' ? '#8fd07a'
        : u.type === 'archer' ? '#c8a06a'
        : isHero ? '#ffe9a8' : '#e6edf5';
      if (u.type !== 'citizen' || u.working) {
        ctx.strokeStyle = tool;
        ctx.lineWidth = isHero ? 3.2 : 2.6;
        ctx.beginPath();
        ctx.moveTo(dvx * r * 0.5, -r * 0.3);
        ctx.lineTo(dvx * r * 2 + swing * 8, -r * 0.9 - swing * 6);
        ctx.stroke();
      }
    }
    ctx.restore();

    if (u.level > 1) {
      for (let i = 0; i < u.level - 1; i++) {
        ctx.fillStyle = '#ffd75e';
        ctx.beginPath();
        ctx.arc(x - 7 + i * 5, cy - r * 2.2, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (u.carry.amount > 0) {
      ctx.fillStyle = resColor(u.carry.res);
      ctx.beginPath();
      ctx.arc(x + r * 1.1, cy - r * 0.9, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    if (u.hp < u.maxHp || selected) {
      this.bar(ctx, x - 13, cy - r * 2.7, 26, 4, u.hp / u.maxHp, hpColor(u.hp / u.maxHp), 'rgba(0,0,0,0.55)');
    }
  }

  // ----------------------------------------------------------------- ejjel

  drawNight(ctx, x0, y0, viewW, viewH, inView) {
    const g = this.g;
    const dark = g.darkness();
    if (dark < 0.02) return;

    ctx.save();
    ctx.fillStyle = `rgba(12, 20, 48, ${dark})`;
    ctx.fillRect(x0, y0, viewW, viewH);

    ctx.globalCompositeOperation = 'lighter';
    const glow = (wx, wy, radiusTiles, strength) => {
      const x = isoX(wx, wy), y = isoY(wx, wy);
      const rx = radiusTiles * Math.SQRT2 * half();
      const ry = radiusTiles * Math.SQRT2 * halfH();
      const gr = ctx.createRadialGradient(x, y, 0, x, y, rx);
      gr.addColorStop(0, `rgba(255, 196, 110, ${strength * dark})`);
      gr.addColorStop(0.45, `rgba(255, 176, 92, ${strength * dark * 0.3})`);
      gr.addColorStop(1, 'rgba(255, 168, 78, 0)');
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      ctx.translate(-x, -y);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    for (const b of g.buildings) {
      if (!b.built || b.type === 'fence' || !inView(b, 9)) continue;
      const r = b.type === 'townhall' ? 7 : b.type === 'tower' ? 6 : b.type === 'house' ? 4.5 : 3.8;
      glow(b.x, b.y, r, 0.34);
    }
    for (const u of g.units) {
      if (u.type !== 'hero' || u.inside || !inView(u, 6)) continue;
      glow(u.x, u.y, 4.5, 0.3);
    }
    ctx.restore();

    // alvo lakosok jelzese a hazak folott
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const b of g.buildings) {
      if (b.type !== 'house' || !b.built || !inView(b, 2)) continue;
      const n = g.units.filter((u) => u.home === b.id && u.inside).length;
      if (!n) continue;
      const cx = isoX(b.tx + b.size / 2, b.ty + b.size / 2);
      const sy = isoY(b.tx + b.size, b.ty + b.size);
      const wallH = WALL_H[b.type] || 36;
      ctx.fillStyle = `rgba(205, 225, 255, ${0.55 + 0.4 * dark})`;
      ctx.fillText('z z', cx + 14 + Math.sin(g.time * 1.6 + b.id) * 3, sy - wallH - b.size * 14);
    }
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------- effektek

  drawEffect(ctx, e) {
    const k = e.t / e.dur;
    const x = isoX(e.x, e.y), y = isoY(e.x, e.y);
    if (e.type === 'float') {
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = resColor(e.res);
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 3;
      ctx.strokeText(e.text, x, y - 30 - k * 26);
      ctx.fillText(e.text, x, y - 30 - k * 26);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    } else if (e.type === 'death') {
      ctx.globalAlpha = (1 - k) * 0.8;
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.ellipse(x, y - 10, 8 + k * 16, (8 + k * 16) * VIEW.pitch, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (e.type === 'rubble') {
      ctx.globalAlpha = (1 - k) * 0.85;
      ctx.fillStyle = '#7a5f3f';
      this.diamond(ctx, e.x - e.size / 2, e.y - e.size / 2, e.size);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (e.type === 'levelup') {
      const u = e.unitId ? this.g.entities.get(e.unitId) : null;
      const ex = isoX(u ? u.x : e.x, u ? u.y : e.y);
      const ey = isoY(u ? u.x : e.x, u ? u.y : e.y);
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = '#ffd75e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 12 + k * 26, (12 + k * 26) * VIEW.pitch, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffd75e';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SZINT!', ex, ey - 44 - k * 16);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
  }

  drawRally(ctx, b) {
    const from = { x: isoX(b.x, b.y), y: isoY(b.x, b.y) };
    const to = { x: isoX(b.rally.x, b.rally.y), y: isoY(b.rally.x, b.rally.y) };
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x, to.y - 22);
    ctx.lineTo(to.x + 13, to.y - 17);
    ctx.lineTo(to.x, to.y - 12);
    ctx.closePath();
    ctx.fill();
  }

  // ------------------------------------------------------ terulet + ghostok

  drawTerritory(ctx) {
    const circles = this.g.territoryCircles(0);
    if (!circles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const c of circles) {
      ctx.fillStyle = 'rgba(90, 170, 90, 0.05)';
      ctx.beginPath();
      ctx.ellipse(isoX(c.x, c.y), isoY(c.x, c.y), c.r * Math.SQRT2 * half(), c.r * Math.SQRT2 * halfH(), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    for (const c of circles) this.groundCircle(ctx, c.x, c.y, c.r, 'rgba(190, 245, 175, 0.38)', true);
  }

  drawTerraGhost(ctx, t) {
    const def = TERRAFORM[t.action];
    this.diamond(ctx, t.tx, t.ty, 1);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = t.ok ? '#6fe06a' : '#ff5a4a';
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = t.ok ? '#bfffb8' : '#ffb0a8';
    ctx.lineWidth = 2;
    ctx.stroke();
    const cx = isoX(t.tx + 0.5, t.ty + 0.5), cy = isoY(t.tx + 0.5, t.ty + 0.5);
    ctx.font = '18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(def.icon, cx, cy);
    if (!t.ok && t.why) {
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillStyle = '#ffd0ca';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 3;
      ctx.strokeText(t.why, cx, cy - 26);
      ctx.fillText(t.why, cx, cy - 26);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  drawPlacement(ctx, p) {
    const def = BUILDINGS[p.type];
    const s = def.size;
    const rot = p.rot || 0;
    const c = {
      n: { x: isoX(p.tx, p.ty), y: isoY(p.tx, p.ty) },
      e: { x: isoX(p.tx + s, p.ty), y: isoY(p.tx + s, p.ty) },
      s: { x: isoX(p.tx + s, p.ty + s), y: isoY(p.tx + s, p.ty + s) },
      w: { x: isoX(p.tx, p.ty + s), y: isoY(p.tx, p.ty + s) },
    };
    const cx = (c.n.x + c.s.x) / 2;

    if (def.work && !def.work.self) {
      this.groundCircle(ctx, p.tx + s / 2, p.ty + s / 2, def.work.radius,
        p.valid ? 'rgba(190,255,180,0.6)' : 'rgba(255,160,150,0.5)', true);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 3;
      const ty = isoY(p.tx + s / 2, p.ty + s / 2) - def.work.radius * Math.SQRT2 * halfH() - 10;
      ctx.strokeText(`${p.nodesInRange ?? 0} lelőhely`, cx, ty);
      ctx.fillText(`${p.nodesInRange ?? 0} lelőhely`, cx, ty);
      ctx.textAlign = 'left';
    }

    // ---- a telek, amit elfoglal
    ctx.globalAlpha = 0.30;
    ctx.fillStyle = p.valid ? '#6fe06a' : '#ff5a4a';
    this.polygon(ctx, [c.n, c.e, c.s, c.w]);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = p.valid ? '#bfffb8' : '#ffb0a8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    this.polygon(ctx, [c.n, c.e, c.s, c.w]);
    ctx.stroke();
    ctx.setLineDash([]);

    // ---- maga az epulet, attetszoen: pontosan azt latod, amit kapsz
    const sprite = buildingSprite(p.type, 1);
    const wallH = (WALL_H[p.type] || 36) * 0.8;

    if (sprite && sprite.width) {
      const sw = s * TILE_W * 1.05;
      const sh = sw * (sprite.height / sprite.width);
      const sx2 = cx - sw / 2;
      const sy2 = c.s.y - sh + 6;
      const mirror = rot === 1 || rot === 2;

      ctx.save();
      if (mirror) {
        ctx.translate(cx, 0);
        ctx.scale(-1, 1);
        ctx.translate(-cx, 0);
      }
      ctx.globalAlpha = 0.66;
      ctx.drawImage(sprite, sx2, sy2, sw, sh);
      // zold/piros arnyalat, hogy lassd, lehet-e ide
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = p.valid ? 'rgba(110, 230, 105, 0.30)' : 'rgba(255, 90, 74, 0.42)';
      ctx.fillRect(sx2, sy2, sw, sh);
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    } else {
      // nincs sajat kepe: a rajzolt doboz kicsinyitett mása
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = p.valid ? '#6fe06a' : '#ff5a4a';
      this.polygon(ctx, [c.w, c.s, { x: c.s.x, y: c.s.y - wallH }, { x: c.w.x, y: c.w.y - wallH }]);
      ctx.fill();
      this.polygon(ctx, [c.s, c.e, { x: c.e.x, y: c.e.y - wallH }, { x: c.s.x, y: c.s.y - wallH }]);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = Math.round(s * 20) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.icon, cx, c.s.y - wallH * 0.55);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }

  // --------------------------------------------------------------- segedek

  polygon(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  }

  selectionDiamond(ctx, c) {
    ctx.strokeStyle = '#eaffb4';
    ctx.lineWidth = 2.5;
    this.polygon(ctx, [c.n, c.e, c.s, c.w]);
    ctx.stroke();
  }

  bar(ctx, x, y, w, h, pct, color, bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, Math.min(1, pct)), h);
  }
}

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (amt < 0) { r *= 1 + amt; g *= 1 + amt; b *= 1 + amt; }
  else { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; }
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

export function hpColor(pct) {
  if (pct > 0.6) return '#5ed46a';
  if (pct > 0.3) return '#f0c341';
  return '#f05a4a';
}

export function resColor(res) {
  return { food: '#ff7a9c', wood: '#8fdc63', gold: '#ffd23f', stone: '#cfd8e2' }[res] || '#fff';
}
