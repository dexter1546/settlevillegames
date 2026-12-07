import { useEffect, useRef } from 'react';
import { unIso, isoX, isoY, TERRAIN } from '../game/constants.js';

const SIZE = 196;

// Attekinto terkep: a teljes palyat mutatja. A terep egyszer keszul el
// egy kis kepre, azt masoljuk minden frissiteskor.
export default function Minimap({ game, onCommand }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const scale = SIZE / game.size;

    // statikus terep-reteg
    const bg = document.createElement('canvas');
    bg.width = game.size;
    bg.height = game.size;
    const bx = bg.getContext('2d');
    const img = bx.createImageData(game.size, game.size);
    for (let y = 0; y < game.size; y++) {
      for (let x = 0; x < game.size; x++) {
        const t = game.terrainAt(x, y);
        let c = [65, 122, 53];
        if (t === TERRAIN.WATER) c = [42, 110, 168];
        else if (t === TERRAIN.SAND) c = [216, 196, 138];
        else if (t === TERRAIN.DIRT) c = [138, 115, 70];
        const i = (y * game.size + x) * 4;
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
      }
    }
    bx.putImageData(img, 0, 0);

    let raf = 0, last = 0;
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 90) return;
      last = now;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bg, 0, 0, SIZE, SIZE);

      for (const n of game.nodes) {
        ctx.fillStyle = n.type === 'tree' ? '#2f6b34'
          : n.type === 'berry' ? '#c0405f'
          : n.type === 'deer' ? '#a07040'
          : n.type === 'gold' ? '#e8bf3c'
          : n.type === 'ore' ? '#b5651d' : '#c3ccd6';
        ctx.fillRect(n.tx * scale, n.ty * scale, Math.max(1.4, scale), Math.max(1.4, scale));
      }
      for (const b of game.buildings) {
        ctx.fillStyle = game.players[b.player].color;
        ctx.fillRect(b.tx * scale, b.ty * scale, Math.max(3, b.size * scale), Math.max(3, b.size * scale));
      }
      for (const u of game.units) {
        if (u.type === 'hero') {
          ctx.fillStyle = '#ffd75e';
          ctx.fillRect(u.x * scale - 2, u.y * scale - 2, 4.5, 4.5);
        } else {
          ctx.fillStyle = game.players[u.player].color;
          ctx.fillRect(u.x * scale - 1, u.y * scale - 1, 2.4, 2.4);
        }
      }

      const al = game.attackAlert;
      if (al && game.time - al.t < 6) {
        ctx.strokeStyle = '#ff4a3a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(al.x * scale, al.y * scale, 5 + Math.sin(game.time * 12) * 2, 0, Math.PI * 2);
        ctx.stroke();
      }

      // izoban a latoszog ferde negyszog: a kepernyo sarkait szamoljuk vissza
      const cam = game.camera;
      const w = window.innerWidth / cam.zoom, h = window.innerHeight / cam.zoom;
      const pts = [[0, 0], [w, 0], [w, h], [0, h]].map(([sx, sy]) => unIso(cam.x + sx, cam.y + sy));
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x * scale, p.y * scale) : ctx.moveTo(p.x * scale, p.y * scale)));
      ctx.closePath();
      ctx.stroke();
    };
    raf = requestAnimationFrame(draw);

    const toWorld = (ev) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - r.left) / r.width) * game.size,
        y: ((ev.clientY - r.top) / r.height) * game.size,
      };
    };

    let dragging = false;
    const jump = (w) => {
      if (game.focusOn) { game.focusOn(w.x, w.y); return; }
      const cam = game.camera;
      cam.x = isoX(w.x, w.y) - window.innerWidth / cam.zoom / 2;
      cam.y = isoY(w.x, w.y) - window.innerHeight / cam.zoom / 2;
    };
    const onDown = (ev) => {
      const w = toWorld(ev);
      if (ev.button === 2) {
        const sel = [...game.selection]
          .map((i) => game.entities.get(i))
          .filter((e) => e && e.kind === 'unit' && e.player === game.humanPlayer);
        if (sel.length) {
          game.commandMove(sel.map((u) => u.id), w.x, w.y);
          onCommand && onCommand();
        }
        return;
      }
      dragging = true;
      jump(w);
    };
    const onMove = (ev) => { if (dragging) jump(toWorld(ev)); };
    const onUp = () => { dragging = false; };
    const onCtx = (ev) => ev.preventDefault();

    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('contextmenu', onCtx);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('contextmenu', onCtx);
    };
  }, [game, onCommand]);

  return <canvas className="minimap" ref={ref} style={{ width: SIZE, height: SIZE }} />;
}
