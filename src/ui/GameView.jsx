import { useEffect, useRef } from 'react';
import { Renderer } from '../game/renderer.js';
import { TILE_W, VIEW, isoX, isoY, BUILDINGS } from '../game/constants.js';

// Epuletet SZANDEKOSAN nem lehet gyorsbillentyuvel valasztani: az epites az
// epites menubol megy (B). Igy a betuk nem lonek felre jatek kozben, es az
// R felszabadult a forgatasra.

// A jatekvaszon: rajzolas, kamera, eger- es billentyu-kezeles.
export default function GameView({ game, placement, setPlacement, terraform, setTerraform, buildOpen, setBuildOpen, onCommand }) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const stateRef = useRef({
    keys: new Set(),
    drag: null,
    dragRect: null,
    mouse: { x: 0, y: 0 },
    hover: null,
    panning: null,
    lastClick: { t: 0, id: null },
    idleIndex: 0,
    rot: 0,               // az epulet allasa lerakas kozben (R billentyu)
  });

  const S = stateRef.current;
  S.placement = placement;
  S.setPlacement = setPlacement;
  S.terraform = terraform;
  S.setTerraform = setTerraform;
  S.setBuildOpen = setBuildOpen;
  S.buildOpen = buildOpen;
  S.onCommand = onCommand;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const renderer = new Renderer(game, canvas);

    // A palya veges: a kamera a szelein megall.
    // Izometrikus vilag: a palya egy nagy rombusz, a kamerat ennek hatarai
    // koze szoritjuk kis rahagyassal.
    const clampCamera = () => {
      const cam = game.camera;
      cam.zoom = Math.max(0.35, Math.min(2.2, cam.zoom));
      const halfW = (game.size * TILE_W) / 2;
      const worldH = game.size * TILE_W * VIEW.pitch;
      const pad = 260;
      cam.x = Math.max(-halfW - pad, Math.min(halfW + pad - renderer.vw / cam.zoom, cam.x));
      cam.y = Math.max(-pad, Math.min(worldH + pad - renderer.vh / cam.zoom, cam.y));
    };

    let centered = false;
    const resize = () => {
      renderer.resize(wrap.clientWidth, wrap.clientHeight);
      if (!centered && renderer.vw > 0) {
        centered = true;
        const hero = game.heroOf(game.humanPlayer);
        if (hero) {
          game.camera.x = isoX(hero.x, hero.y) - renderer.vw / game.camera.zoom / 2;
          game.camera.y = isoY(hero.x, hero.y) - (renderer.vh - 120) / game.camera.zoom / 2;
        }
      }
      clampCamera();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const centerOn = (wx, wy) => {
      const cam = game.camera;
      cam.x = isoX(wx, wy) - renderer.vw / cam.zoom / 2;
      cam.y = isoY(wx, wy) - renderer.vh / cam.zoom / 2;
      clampCamera();
    };
    game.focusOn = centerOn; // a HUD is hasznalja

    // ---------------------------------------------------------- segedek

    const world = (ev) => {
      const r = canvas.getBoundingClientRect();
      return renderer.screenToWorld(ev.clientX - r.left, ev.clientY - r.top);
    };
    const screen = (ev) => {
      const r = canvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };

    // A lakosok onalloan dolgoznak: nem jelolhetok ki, a kattintas atmegy rajtuk.
    const pickAt = (w) => {
      let best = null, bestD = Infinity;
      for (const u of game.queryUnits(w.x, w.y, 1.2)) {
        if (u.type === 'citizen') continue;
        const d = Math.hypot(u.x - w.x, u.y - w.y);
        if (d < u.radius + 0.35 && d < bestD) { bestD = d; best = u; }
      }
      if (best) return best;
      return game.occupantAt(Math.floor(w.x), Math.floor(w.y));
    };

    const selectedIds = () => [...game.selection];

    const buildersForPlacement = () => {
      const sel = selectedIds()
        .map((i) => game.entities.get(i))
        .filter((e) => e && e.kind === 'unit' && e.player === game.humanPlayer && e.def.buildRate);
      return sel.map((u) => u.id);
    };

    const ghostTile = (w, type) => {
      const def = BUILDINGS[type];
      return {
        tx: Math.floor(w.x - def.size / 2 + 0.5),
        ty: Math.floor(w.y - def.size / 2 + 0.5),
      };
    };

    // ------------------------------------------------------------- eger

    const onMouseDown = (ev) => {
      canvas.focus();
      const w = world(ev);
      const s = screen(ev);
      S.mouse = s;

      if (ev.button === 1) {
        S.panning = { x: ev.clientX, y: ev.clientY, camX: game.camera.x, camY: game.camera.y };
        ev.preventDefault();
        return;
      }

      if (ev.button === 0) {
        if (S.terraform) {
          const tx = Math.floor(w.x), ty = Math.floor(w.y);
          const ids = [...game.selection]
            .map((i) => game.entities.get(i))
            .filter((e) => e && e.kind === 'unit' && e.player === game.humanPlayer && e.def.terraformer)
            .map((u) => u.id);
          if (!game.readOnly) game.commandTerraform(ids, S.terraform, tx, ty);
          S.onCommand();
          return;
        }
        if (S.placement) {
          const { tx, ty } = ghostTile(w, S.placement);
          const b = game.readOnly
            ? null
            : game.placeBuilding(S.placement, tx, ty, buildersForPlacement(), S.rot);
          if (b && !ev.shiftKey) S.setPlacement(null);
          S.onCommand();
          return;
        }
        S.drag = { sx: s.x, sy: s.y, wx: w.x, wy: w.y, shift: ev.shiftKey, moved: false };
        return;
      }

      if (ev.button === 2) {
        if (S.terraform) { S.setTerraform(null); S.onCommand(); return; }
        if (S.placement) { S.setPlacement(null); return; }
        const target = pickAt(w);
        const sel = selectedIds().map((i) => game.entities.get(i)).filter(Boolean);
        const ownBuildings = sel.filter((e) => e.kind === 'building' && e.player === game.humanPlayer);
        const ownUnits = sel.filter((e) => e.kind === 'unit' && e.player === game.humanPlayer);

        if (ownBuildings.length && !ownUnits.length) {
          for (const b of ownBuildings) b.rally = { x: w.x, y: w.y };
          game.effects.push({ type: 'float', x: w.x, y: w.y, t: 0, dur: 0.8, text: 'Gyülekező', res: 'gold' });
          return;
        }
        if (ownUnits.length) {
          const kind = game.readOnly ? null : game.commandSmart(ownUnits.map((u) => u.id), w.x, w.y, target);
          game.effects.push({
            type: 'float', x: w.x, y: w.y, t: 0, dur: 0.6,
            text: kind === 'attack' ? '⚔' : kind === 'employ' ? '🛠' : '⬦',
            res: kind === 'attack' ? 'food' : 'stone',
          });
          S.onCommand();
        }
      }
    };

    const onMouseMove = (ev) => {
      const s = screen(ev);
      S.mouse = s;
      const w = world(ev);
      S.hover = w;

      if (S.panning) {
        const cam = game.camera;
        cam.x = S.panning.camX - (ev.clientX - S.panning.x) / cam.zoom;
        cam.y = S.panning.camY - (ev.clientY - S.panning.y) / cam.zoom;
        clampCamera();
        return;
      }
      if (S.drag) {
        const dx = s.x - S.drag.sx, dy = s.y - S.drag.sy;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          S.drag.moved = true;
          S.dragRect = {
            x: Math.min(S.drag.sx, s.x), y: Math.min(S.drag.sy, s.y),
            w: Math.abs(dx), h: Math.abs(dy),
          };
        }
      }
    };

    const onMouseUp = (ev) => {
      if (ev.button === 1) { S.panning = null; return; }
      if (ev.button !== 0 || !S.drag) return;
      const w = world(ev);
      const drag = S.drag;
      const rect = S.dragRect;
      S.drag = null;
      S.dragRect = null;

      if (drag.moved && rect) {
        if (!drag.shift) game.selection.clear();
        // izoban a keretet kepernyo-teren ellenorizzuk
        for (const u of game.units) {
          if (u.player !== game.humanPlayer || u.type === 'citizen') continue;
          const p = renderer.worldToScreen(u.x, u.y);
          if (p.x >= rect.x && p.x <= rect.x + rect.w
              && p.y >= rect.y - 24 && p.y <= rect.y + rect.h) game.selection.add(u.id);
        }
      } else {
        const e = pickAt(w);
        const now = performance.now();
        const dbl = e && S.lastClick.id === e.id && now - S.lastClick.t < 320;
        S.lastClick = { t: now, id: e ? e.id : null };

        if (!e) {
          if (!drag.shift) game.selectDefault();
        } else if (dbl && e.kind === 'unit' && e.player === game.humanPlayer) {
          game.selection.clear();
          for (const u of game.units) {
            if (u.player !== game.humanPlayer || u.type !== e.type) continue;
            const p = renderer.worldToScreen(u.x, u.y);
            if (p.x >= -20 && p.y >= -20 && p.x <= renderer.vw + 20 && p.y <= renderer.vh + 20) {
              game.selection.add(u.id);
            }
          }
        } else if (drag.shift && e.player === game.humanPlayer) {
          if (game.selection.has(e.id)) game.selection.delete(e.id);
          else game.selection.add(e.id);
        } else {
          game.selection.clear();
          game.selection.add(e.id);
        }
      }
      game.ensureSelection();
      S.onCommand();
    };

    const onWheel = (ev) => {
      ev.preventDefault();
      const cam = game.camera;
      const s = screen(ev);
      const before = renderer.screenToWorld(s.x, s.y);
      cam.zoom *= ev.deltaY > 0 ? 0.88 : 1.14;
      clampCamera();
      const after = renderer.screenToWorld(s.x, s.y);
      // a kurzor alatti pont maradjon helyben (izometrikus vetitessel)
      cam.x += isoX(before.x, before.y) - isoX(after.x, after.y);
      cam.y += isoY(before.x, before.y) - isoY(after.x, after.y);
      clampCamera();
    };

    const onContext = (ev) => ev.preventDefault();

    // -------------------------------------------------------- billentyuk

    const onKeyDown = (ev) => {
      const tag = ev.target && ev.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = ev.key.toLowerCase();
      S.keys.add(k);

      if (k === 'f1') {
        ev.preventDefault();
        const hero = game.heroOf(game.humanPlayer);
        if (hero) {
          game.selection.clear();
          game.selection.add(hero.id);
          centerOn(hero.x, hero.y);
          S.onCommand();
        }
        return;
      }

      if (k === 'escape') {
        if (S.terraform) S.setTerraform(null);
        else if (S.placement) S.setPlacement(null);
        else if (S.buildOpen) S.setBuildOpen(false);
        else game.selectDefault();
        S.onCommand();
        return;
      }

      if (k === 'a' && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        game.selection.clear();
        for (const u of game.units) {
          if (u.player === game.humanPlayer && u.type !== 'citizen' && u.type !== 'hero') game.selection.add(u.id);
        }
        S.onCommand();
        return;
      }

      if (/^[1-9]$/.test(k)) {
        const n = +k;
        if (ev.ctrlKey || ev.metaKey) {
          game.groups.set(n, new Set(game.selection));
          ev.preventDefault();
        } else {
          const g = game.groups.get(n);
          if (g && g.size) {
            game.selection.clear();
            for (const id of g) if (game.entities.get(id)) game.selection.add(id);
            if (ev.shiftKey) {
              const first = game.entities.get([...game.selection][0]);
              if (first) centerOn(first.x, first.y);
            }
          }
        }
        S.onCommand();
        return;
      }

      // R: forgatás lerakás közben
      if (k === 'r' && !ev.ctrlKey && S.placement) {
        S.rot = (S.rot + 1) % 4;
        S.onCommand();
        return;
      }
      if (k === 'b' && !ev.ctrlKey) { S.setBuildOpen(S.buildOpen === 'build' ? null : 'build'); return; }
      if (k === 'n' && !ev.ctrlKey) { S.setBuildOpen(S.buildOpen === 'terra' ? null : 'terra'); return; }

      if (k === ' ') {
        ev.preventDefault();
        const alert = game.attackAlert;
        if (alert && game.time - alert.t < 20) centerOn(alert.x, alert.y);
        else {
          const hall = game.townhallOf(game.humanPlayer) || game.heroOf(game.humanPlayer);
          if (hall) centerOn(hall.x, hall.y);
        }
        return;
      }

      if (k === '.') {
        // korbejarjuk azokat az epuleteket, ahol van szabad munkahely vagy gond van
        const list = game.buildings.filter(
          (b) => b.player === game.humanPlayer && b.built &&
            ((b.def.work && b.workers.length < game.workerCap(b)) || b.warning || b.noFood)
        );
        if (list.length) {
          const b = list[S.idleIndex++ % list.length];
          game.selection.clear();
          game.selection.add(b.id);
          centerOn(b.x, b.y);
          S.onCommand();
        } else {
          game.notify('Nincs szabad munkahely — építs vagy fejlessz termelő épületet!', 'warn');
          S.onCommand();
        }
        return;
      }

      if (k === 'x') {
        const sel = [...game.selection]
          .map((i) => game.entities.get(i))
          .filter((e) => e && e.kind === 'unit' && e.player === game.humanPlayer && e.type !== 'citizen');
        if (sel.length) {
          const w = renderer.screenToWorld(S.mouse.x, S.mouse.y);
          game.commandMove(sel.map((u) => u.id), w.x, w.y, true);
          S.onCommand();
        }
      }
    };

    const onKeyUp = (ev) => S.keys.delete(ev.key.toLowerCase());
    const onBlur = () => S.keys.clear();

    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // ----------------------------------------------------------- fociklus

    let raf = 0;
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      const cam = game.camera;
      const sp = 700 * dt / cam.zoom;
      const K = S.keys;
      let dx = 0, dy = 0;
      if (K.has('arrowleft') || K.has('a')) dx -= sp;
      if (K.has('arrowright') || K.has('d')) dx += sp;
      if (K.has('arrowup') || K.has('w')) dy -= sp;
      if (K.has('arrowdown') || K.has('s')) dy += sp;
      if (dx || dy) { cam.x += dx; cam.y += dy; clampCamera(); }

      game.update(dt);

      let placementInfo = null;
      if (S.placement && S.hover) {
        const def = BUILDINGS[S.placement];
        const w = renderer.screenToWorld(S.mouse.x, S.mouse.y);
        const { tx, ty } = ghostTile(w, S.placement);
        let nodesInRange = 0;
        if (def.work && !def.work.self) {
          const cx = tx + def.size / 2, cy = ty + def.size / 2;
          for (const n of game.nodes) {
            if (n.res === def.work.res && Math.hypot(n.x - cx, n.y - cy) <= def.work.radius) nodesInRange++;
          }
        }
        placementInfo = {
          type: S.placement, tx, ty, nodesInRange, rot: S.rot,
          valid: game.canPlace(S.placement, tx, ty, false, 0) && game.canAfford(0, def.cost)
            && !(def.unique && game.buildingsOf(game.humanPlayer, S.placement).length),
        };
      }
      let terraInfo = null;
      if (S.terraform && S.hover) {
        const w = renderer.screenToWorld(S.mouse.x, S.mouse.y);
        const tx = Math.floor(w.x), ty = Math.floor(w.y);
        const check = game.terraformCheck(0, S.terraform, tx, ty);
        terraInfo = { action: S.terraform, tx, ty, ok: check.ok, why: check.why };
      }
      renderer.render({ dragRect: S.dragRect, placement: placementInfo, terraform: terraInfo });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [game]);

  return (
    <div className="game-view" ref={wrapRef}>
      <canvas ref={canvasRef} tabIndex={0} />
    </div>
  );
}
