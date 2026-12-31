// main.js — витрина gestures-lab.
import { events as bus } from './event-system.js';
import { startInput } from './input.js';
import { startPointer } from './input-pointer.js';
import './gestures.js'; // сам подписывается на кнопки при импорте
import { taskById } from './tasks/index.js';
import { wrapText } from './tasks/utils.js';
import { hideFlaskOverlay, drawBottleIcon } from './tasks/challenges/flask.js';

const canvas = document.getElementById('lab');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;

startInput();
startPointer(canvas);

function resize() {
  const d = Math.min(window.devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  canvas.width = W * d; canvas.height = H * d;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', resize); resize();

const LIME = '#c6ff33';
const MID  = 'rgba(198,255,51,.45)';
const DIM  = 'rgba(198,255,51,.16)';
const BG   = '#0b0f0c';
const TAU  = Math.PI * 2;

const TILES = [
  { id: 'ring',   title: 'кольцо-прицел' },
  { id: 'arc',    title: 'дуга' },
  { id: 'sector', title: 'сектор' },
  { id: 'dual',   title: 'два клика' },
  { id: 'flask',  title: 'мини-игра flask' },
  { id: 'next',   title: 'следующая мини-игра' },
];

const app = {
  phase: 'showcase',   // showcase | armed | running | result
  hover: null,
  sel: null,           // выбранная задача
  rect: null,          // текущий прямоугольник тайла/арены
  anim: null,          // { from, to, t, dur, onDone }
  trial: null,
  result: null,
  now: 0,
};

// ---- навигация по витрине: крестовина ----
const NAV = { Up: [0, -1], Down: [0, 1], Left: [-1, 0], Right: [1, 0] };
const GRID = [ // flask слева, сетка 2x2 в центре, «?» справа
  ['flask', 'ring', 'arc', 'next'],
  ['sector', 'dual'],
];

function moveSelection(dx, dy) {
  if (app.phase !== 'showcase' || app.anim) return;
  if (!app.hover) { app.hover = 'flask'; return; }
  let r = -1, c = -1;
  for (let i = 0; i < GRID.length; i++) {
    const j = GRID[i].indexOf(app.hover);
    if (j !== -1) { r = i; c = j; break; }
  }
  if (r === -1) return;
  const nr = Math.max(0, Math.min(GRID.length - 1, r + dy));
  const nc = Math.max(0, Math.min(GRID[nr].length - 1, c + dx));
  app.hover = GRID[nr][nc];
}

/* ---------- геометрия ---------- */

const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;

const inRect = (p, r) =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

function tileRects() {
  const s = Math.min(H*.26, W*.17), g = s * .34;
  const S = s * 1.18;                      // боковые тайлы (flask и «?») крупнее сетки
  const gx = W/2 - s - g/2, gy = H/2 - s - g/2;
  return {
    flask:  { x: gx - g - S,     y: H/2 - S/2,   w: S, h: S },
    ring:   { x: gx,             y: gy,          w: s, h: s },
    arc:    { x: gx+s+g,         y: gy,          w: s, h: s },
    sector: { x: gx,             y: gy+s+g,      w: s, h: s },
    dual:   { x: gx+s+g,         y: gy+s+g,      w: s, h: s },
    next:   { x: gx+2*(s+g),     y: H/2 - S/2,   w: S, h: S },
  };
}
const arenaRect = () => {
  const side = Math.min(W, H) * .6;
  return { x: (W - side) / 2, y: (H - side) / 2, w: side, h: side };
};
const lerpRect = (a, b, t) => ({
  x: a.x + (b.x - a.x)*t, y: a.y + (b.y - a.y)*t,
  w: a.w + (b.w - a.w)*t, h: a.h + (b.h - a.h)*t,
});

/* ---------- переходы состояний ---------- */

function morph(to, dur, onDone) {
  app.anim = { from: { ...app.rect }, to, t: 0, dur, onDone };
}
function select(id) {
  if (id === 'next') return; // заглушка: следующая мини-игра ещё в работе
  app.sel = id;
  app.rect = { ...tileRects()[id] };
  app.phase = 'armed';
  morph(arenaRect(), 350);
}
// в back(): спрятать оверлей, иначе последний кадр колбы повиснет над витриной
function back() {
  if (app.anim) return;
  morph(tileRects()[app.sel], 320, () => {
    hideFlaskOverlay();
    app.phase = 'showcase';
    app.sel = app.rect = app.trial = app.result = null;
  });
}
function startTrial() {
  app.trial = taskById(app.sel).spawn(app.now);
  app.phase = 'running';
}
function finish(verdict) {
  app.result = { ...verdict, t: app.now };
  app.phase = 'result';
  console.log('[gestures-lab] task:completed',
    { task: app.sel, ok: verdict.ok, timeMs: verdict.timeMs });
}

function actionPress() {
  if (app.anim) return;
  if (app.phase === 'showcase') {
    if (app.hover) select(app.hover);
    return;
  }
  if (app.phase === 'armed') {
    const task = taskById(app.sel);
    if (!task) return;
    startTrial();
    task.press?.(app.trial, app.now);
    return;
  }
  if (app.phase === 'running') {
    const task = taskById(app.sel);
    if (task.judge) finish(task.judge(app.trial, app.now));
    else task.press?.(app.trial, app.now);
    return;
  }
}

function actionRelease() {
  if (app.phase !== 'running' || !app.trial) return;
  const task = taskById(app.sel);
  const v = task?.release?.(app.trial, app.now);
  if (v) finish(v);
}

// Мышь/тач: pointer:down — клик и действие, pointer:move — hover
bus.on('pointer:down', (p) => {
  const pt = { x: p.x * W, y: p.y * H };
  if (app.phase === 'showcase') {
    if (app.anim) return;
    const rects = tileRects();
    for (const t of TILES) if (inRect(pt, rects[t.id])) { select(t.id); break; }
  } else {
    actionPress();
  }
});

bus.on('pointer:up', () => actionRelease());

bus.on('pointer:move', (p) => {
  if (app.phase !== 'showcase' || app.anim) return;
  const pt = { x: p.x * W, y: p.y * H };
  app.hover = null;
  const rects = tileRects();
  for (const t of TILES) if (inRect(pt, rects[t.id])) { app.hover = t.id; break; }
});

// Кнопки: B — выход (мгновенно, на нажатии), A — действие (на отпускании, tap)
bus.on('button:pressed', (b) => {
  if (b.name === 'A') { actionPress(); return; }
  if (b.name === 'B' && app.phase !== 'showcase') { back(); return; }
  if (NAV[b.name]) moveSelection(...NAV[b.name]);
});
bus.on('button:released', (b) => {
  if (b.name === 'A') actionRelease();
});

// ---- стик с порогом и кулдауном ----
let navCd = 0;
bus.on('stick:moved', ({ x, y }) => {
  if (app.phase !== 'showcase') return;
  const now = performance.now();
  if (now < navCd) return;
  if (Math.abs(x) > 0.7 || Math.abs(y) > 0.7) {
    moveSelection(x > 0.7 ? 1 : x < -0.7 ? -1 : 0, y > 0.7 ? 1 : y < -0.7 ? -1 : 0);
    navCd = now + 200; // повтор через 200 мс при удержании
  }
});

/* ---------- примитивы ---------- */

function roundRectPath(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y,     x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x,     y + h, r);
  ctx.arcTo(x,     y + h, x,     y,     r);
  ctx.arcTo(x,     y,     x + w, y,     r);
  ctx.closePath();
}
function dot(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
function wedge(cx, cy, r, a0, a1) {
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a0, a1); ctx.closePath();
}

/* ---------- живые превью (attract-режим) ---------- */

const Preview = {
  draw(id, q, now) {
    const cx = q.x + q.w/2, cy = q.y + q.h/2, r = Math.min(q.w, q.h) * .3;
    ctx.strokeStyle = DIM; ctx.lineWidth = 1.5;
    if (id === 'ring') {
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
        const p = (Math.sin(now * 2) + 1) / 2;
        ctx.fillStyle = `rgba(198,255,51,${(.12 + .18 * p).toFixed(3)})`;
        wedge(cx, cy, r, -Math.PI/2 - .4, -Math.PI/2 + .4); ctx.fill();
        ctx.fillStyle = LIME;
        dot(cx + Math.cos(now * 1.3) * r, cy + Math.sin(now * 1.3) * r, 4);
    } else if (id === 'arc') {
        const AL = Math.PI * 160 / 180, AR = Math.PI * 20 / 180;
        const ang = t => AL - (AL - AR) * t;
        const r2 = Math.min(q.w, q.h) * .38;

        // база
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(cx, cy, r2, AR, AL); ctx.strokeStyle = MID; ctx.stroke();

        // сегмент
        const c = .65, h = .07;
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(cx, cy, r2, ang(c + h), ang(c - h)); ctx.strokeStyle = LIME; ctx.stroke();

        // маркер: ходит туда-сюда по дуге
        const k = (Math.sin(now * 1.6) + 1) / 2;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang(k)) * r2, cy + Math.sin(ang(k)) * r2, 4, 0, TAU);
        ctx.fillStyle = LIME; ctx.fill();

    } else if (id === 'sector') {
        const half = .25 + .35 * (Math.sin(now * 1.8) + 1) / 2;
        ctx.fillStyle = 'rgba(198,255,51,.4)';
        wedge(cx, cy, r, -Math.PI/2 - half, -Math.PI/2 + half); ctx.fill();
        ctx.fillStyle = LIME; dot(cx, cy, 3);
    } else if (id === 'flask') {
      // рендер ровно тем же кодом, что и в арене: flask.js → drawBottleIcon
      // (геометрия из chemicalBottle.svg, стенки WALL_T, жидкость клипается в полость)
      const size = q.w * .58;
      const h = size * 321 / 236;
      const x = q.x + (q.w - size) / 2;
      const y = q.y + (q.h - h) / 2 - q.h * .04;
      const lvl = 42 + 14 * Math.sin(now * 1.2);   // уровень «дышит»
      drawBottleIcon(ctx, x, y, size, lvl, now);
    } else if (id === 'next') {
      // пульсирующий знак вопроса — будущая мини-игра
      const p = .5 + .5 * Math.sin(now * 2.2);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.round(q.w * .34)}px monospace`;
      ctx.fillStyle = `rgba(198,255,51,${(.30 + .35 * p).toFixed(3)})`;
      ctx.fillText('?', q.x + q.w / 2, q.y + q.h / 2);
      ctx.fillStyle = `rgba(198,255,51,${(.15 + .2 * p).toFixed(3)})`;
      ctx.font = '11px monospace';
      ctx.fillText('скоро', q.x + q.w / 2, q.y + q.h * .78);
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    } else if (id === 'dual') {
      // две точки-цели, пульсируют по очереди
      const off = q.w * .22;
      [-1, 1].forEach((sgn, i) => {
        const p = .5 + .5 * Math.sin(now * 3 + i * Math.PI);
        ctx.beginPath();
        ctx.arc(cx + sgn * off, cy, r * (.3 + .25 * p), 0, TAU);
        ctx.strokeStyle = MID; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = LIME; dot(cx + sgn * off, cy, 3);
      });
    }
  }
};

/* ---------- отрисовка ---------- */

function draw() {
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'left';
  ctx.fillStyle = MID; ctx.font = '600 13px monospace';
  ctx.fillText('GESTURES-LAB', 24, 34);

  if (app.phase === 'showcase') drawShowcase(); else drawArena();

  ctx.fillStyle = 'rgba(198,255,51,.35)'; ctx.font = '11px monospace';
  ctx.fillText(
    app.phase === 'showcase'
      ? 'A / Space — старт · мышь или тап — выбор'
      : 'A — действие · B / Esc — назад',
    24, H - 20
  );
}

function drawShowcase() {
  const rects = tileRects();
  for (const t of TILES) {
    const q = rects[t.id], hov = app.hover === t.id;
    ctx.strokeStyle = hov ? LIME : MID;
    ctx.lineWidth = hov ? 2 : 1;
    roundRectPath(q.x, q.y, q.w, q.h, 10); ctx.stroke();
    ctx.save(); roundRectPath(q.x, q.y, q.w, q.h, 10); ctx.clip();
    Preview.draw(t.id, q, app.now);
    ctx.restore();
    ctx.fillStyle = hov ? LIME : MID;
    ctx.font = '12px monospace'; ctx.textAlign = 'center';
    ctx.fillText(t.title, q.x + q.w / 2, q.y + q.h + 20);
    if (t.id === 'flask') {
      ctx.font = '10px monospace';
      ctx.fillStyle = 'rgba(198,255,51,.35)';
      ctx.fillText('в процессе', q.x + q.w / 2, q.y + q.h + 34);
    }
    ctx.textAlign = 'left';
  }
}

function drawArena() {
  const q = app.rect; if (!q) return;

  // тональность результата: лайм на успехе, красный на провале, лайм вне result
  const fail = app.phase === 'result' && !app.result.ok;
  const ACCrgb = fail ? '255,68,1' : '198,255,51';
  const ACC    = fail ? '#ff4401'  : LIME;

  const pulse = .5 + .3 * Math.sin(app.now * 4);
  ctx.strokeStyle = `rgba(${ACCrgb},${pulse.toFixed(3)})`;
  ctx.lineWidth = 2;
  roundRectPath(q.x, q.y, q.w, q.h, 12); ctx.stroke();

  const cx = q.x + q.w / 2, cy = q.y + q.h / 2;
  const title = TILES.find(x => x.id === app.sel).title;

  ctx.fillStyle = ACC; ctx.textAlign = 'center';
  ctx.font = `600 ${Math.max(12, q.w * .055)}px monospace`;
  ctx.fillText(title, cx, q.y + 25);

  if (app.phase === 'armed') {
    const task = taskById(app.sel);
    ctx.font = `${Math.max(11, q.w * .04)}px monospace`;
    if (task) {
      ctx.fillStyle = MID;
      wrapText(ctx, task.armedHint, cx, cy - q.w * .26, 250, 13);
      drawButtonGlyph(cx, cy, Math.sin(app.now * 4) * 3 + 1, q.w * .08);
    } else {
      ctx.fillStyle = MID;
      ctx.fillText('квадрат ждёт жильца', cx, cy - q.w * .03);
    }
  } else if (app.phase === 'running') {
    taskById(app.sel).draw(ctx, q, app.trial);
  } else if (app.phase === 'result') {
    // сцена доигрывается у всех задач — финал колбы виден вживую
    taskById(app.sel).draw(ctx, q, app.trial);

    // баннер — всем, кроме колбы: у неё исход показывает сама сцена
    if (app.sel !== 'flask') {
      const dtR = app.now - app.result.t;
      const show = Math.min(1, Math.max(0, (dtR - 0.6) / .2));
      if (show > 0) {
        ctx.save();
        ctx.globalAlpha = show;
        const by = q.y + q.h * .08;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        // подложка в тональности результата
        ctx.fillStyle = `rgba(${ACCrgb},${(fail ? .16 : .14).toFixed(3)})`;
        roundRectPath(q.x, q.y, q.w, q.h, 12); ctx.fill();

        ctx.font = `600 ${Math.max(16, q.w * .07)}px monospace`;
        ctx.fillStyle = ACC;
        ctx.fillText(app.result.ok ? 'УСПЕХ' : 'МИМО', cx, by + q.w * .06);

        ctx.font = `${Math.max(11, q.w * .04)}px monospace`;
        ctx.fillStyle = fail ? 'rgba(255,110,70,.85)' : 'rgba(198,255,51,.85)';
        ctx.fillText(app.result.timeMs + ' мс', cx, by + q.w * .15);
        ctx.restore();               // restore внутри той же пары
      }
    }
  }
  ctx.textAlign = 'left';
}

function drawButtonGlyph(cx, cy, lift, r) {
  ctx.strokeStyle = LIME; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy - lift, r, 0, TAU); ctx.stroke();
  ctx.fillStyle = LIME;
  ctx.font = `600 ${Math.max(12, r * .8)}px monospace`; ctx.textAlign = 'center';
  ctx.fillText('A', cx, cy - lift + r * .3);
  ctx.textAlign = 'left';
}

/* ---------- цикл ---------- */

let last = performance.now();
function frame(ts) {
  const dt = Math.min(.05, (ts - last) / 1000); last = ts;
  app.now = ts / 1000;

  if (app.anim) {
    app.anim.t = Math.min(1, app.anim.t + dt * 1000 / app.anim.dur);
    app.rect = lerpRect(app.anim.from, app.anim.to, ease(app.anim.t));
    if (app.anim.t >= 1) { const cb = app.anim.onDone; app.anim = null; cb && cb(); }
  }
  if (app.trial) {
    const task = taskById(app.sel);
    task.step?.(app.trial, dt);            // тик и в running, и в result
    if (app.phase === 'running') {
      const deadline = task.deadline ?? 4;
      if (app.now - app.trial.t0 > deadline)
        finish({ ok: false, timeMs: Math.round(deadline * 1000) });
    }
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
