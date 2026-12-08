// main.js — витрина gestures-lab.
// Один рендер, четыре состояния: showcase → armed → running → result.
// Переходы — морфинг прямоугольника тайла в арену и обратно.
// Пробное кольцо встроено как демо первой механики; когда задач станет две,
// логика испытания переезжает в src/tasks/ring.js.
import { events as bus } from './event-system.js';
import { startInput } from './input.js';
import { startPointer } from './input-pointer.js';
import './gestures.js'; // сам подписывается на кнопки при импорте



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
  { id: 'dual',   title: 'два стика' },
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
const GRID = [ // порядок обхода: ring, arc, sector, dual
  ['ring', 'arc'],
  ['sector', 'dual'],
];

function moveSelection(dx, dy) {
  if (app.phase !== 'showcase' || app.anim) return;
  if (!app.hover) { app.hover = 'ring'; return; } // ничего не выбрано — старт с первого
  const cur = TILES.findIndex(t => t.id === app.hover);
  const col = cur % 2, row = Math.floor(cur / 2);
  const nc = Math.max(0, Math.min(1, col + dx));
  const nr = Math.max(0, Math.min(1, row + dy));
  app.hover = GRID[nr][nc];
}

/* ---------- геометрия ---------- */

const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;
const angDiff = (a, b) => {
  let d = (a - b) % TAU;
  if (d >  Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
const inRect = (p, r) =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

function tileRects() {
  const s = Math.min(W, H) * .26, g = s * .38;
  const gx = W/2 - s - g/2, gy = H/2 - s - g/2;
  return {
    ring:   { x: gx,     y: gy,     w: s, h: s },
    arc:    { x: gx+s+g, y: gy,     w: s, h: s },
    sector: { x: gx,     y: gy+s+g, w: s, h: s },
    dual:   { x: gx+s+g, y: gy+s+g, w: s, h: s },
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
  app.sel = id;
  app.rect = { ...tileRects()[id] };
  app.phase = 'armed';
  morph(arenaRect(), 350);
}
function back() {
  if (app.anim) return;
  morph(tileRects()[app.sel], 320, () => {
    app.phase = 'showcase';
    app.sel = app.rect = app.trial = app.result = null;
  });
}
function startTrial() {
  app.trial = {
    angle: Math.random() * TAU,
    speed: 2.0 + Math.random() * .8,   // рад/с — ручка из будущего конфига задачи
    half:  .42,                        // полуширина сектора
    t0:    app.now,
  };
  app.phase = 'running';
}
function finish(ok) {
  app.result = {
    ok,
    timeMs: Math.round((app.now - app.trial.t0) * 1000),
    speed:  +app.trial.speed.toFixed(2),
    t: app.now,
  };
  app.phase = 'result';
  // первая телеметрия: снимок конфига рядом с попыткой — фундамент DDA
  console.log('[gestures-lab] task:completed', {
    task: app.sel, ok, timeMs: app.result.timeMs,
    config: { markerSpeed: app.result.speed, sectorHalf: app.trial.half },
  });
}
function evalPress() {
  const d = Math.abs(angDiff(app.trial.angle, -Math.PI / 2));
  finish(d <= app.trial.half);
}
function pressAction() {
  if (app.anim) return;
  if (app.phase === 'armed'   && app.sel === 'ring') startTrial();
  else if (app.phase === 'running') evalPress();
  else if (app.phase === 'result')  back();
}

// Мышь/тач: pointer:down — клик и действие, pointer:move — hover
bus.on('pointer:down', (p) => {
  const pt = { x: p.x * W, y: p.y * H };
  if (app.phase === 'showcase') {
    if (app.anim) return;
    const rects = tileRects();
    for (const t of TILES) if (inRect(pt, rects[t.id])) { select(t.id); break; }
  } else {
    pressAction();
  }
});

bus.on('pointer:move', (p) => {
  if (app.phase !== 'showcase' || app.anim) return;
  const pt = { x: p.x * W, y: p.y * H };
  app.hover = null;
  const rects = tileRects();
  for (const t of TILES) if (inRect(pt, rects[t.id])) { app.hover = t.id; break; }
});

// Кнопки: B — выход (мгновенно, на нажатии), A — действие (на отпускании, tap)
bus.on('button:pressed', (b) => {
  if (b.name === 'B' && (app.phase === 'armed' || app.phase === 'running')) { back(); return; }
  if (b.name === 'A') {
    if (app.phase === 'showcase' && app.hover && !app.anim) { select(app.hover); return; }
    if (app.phase === 'armed' && app.sel === 'ring') { startTrial(); return; }
    if (app.phase === 'running') { evalPress(); return; }
    if (app.phase === 'result') { back(); return; }
  }
  if (NAV[b.name]) moveSelection(...NAV[b.name]);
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
      const cy2 = cy + q.h * .14;
      ctx.beginPath(); ctx.arc(cx, cy2, r, -Math.PI * .85, -Math.PI * .15); ctx.stroke();
      const k = (Math.sin(now * 1.6) + 1) / 2;
      const a = -Math.PI * .85 + Math.PI * .7 * k;
      ctx.fillStyle = LIME;
      dot(cx + Math.cos(a) * r, cy2 + Math.sin(a) * r, 4);
    } else if (id === 'sector') {
      const half = .25 + .35 * (Math.sin(now * 1.8) + 1) / 2;
      ctx.fillStyle = 'rgba(198,255,51,.4)';
      wedge(cx, cy, r, -Math.PI/2 - half, -Math.PI/2 + half); ctx.fill();
      ctx.fillStyle = LIME; dot(cx, cy, 3);
    } else if (id === 'dual') {
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      const a = now * 1.5;
      ctx.fillStyle = LIME;
      dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4);
      dot(cx + Math.cos(-a * 1.3) * r * .55, cy + Math.sin(-a * 1.3) * r * .55, 4);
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
    ctx.textAlign = 'left';
  }
}

function drawArena() {
  const q = app.rect; if (!q) return;
  const pulse = .5 + .3 * Math.sin(app.now * 4);
  ctx.strokeStyle = `rgba(198,255,51,${pulse.toFixed(3)})`;
  ctx.lineWidth = 2;
  roundRectPath(q.x, q.y, q.w, q.h, 12); ctx.stroke();

  const cx = q.x + q.w / 2, cy = q.y + q.h / 2;
  const title = TILES.find(x => x.id === app.sel).title;

  ctx.fillStyle = LIME; ctx.textAlign = 'center';
  ctx.font = `600 ${Math.max(12, q.w * .055)}px monospace`;
  ctx.fillText(title, cx, q.y + 30);

  if (app.phase === 'armed') {
    ctx.font = `${Math.max(11, q.w * .04)}px monospace`;
    if (app.sel === 'ring') {
      ctx.fillStyle = MID;
      ctx.fillText('нажми, чтобы начать', cx, cy - q.w * .18);
      drawButtonGlyph(cx, cy, Math.sin(app.now * 4) * 3 + 1, q.w * .08);
      ctx.fillStyle = 'rgba(198,255,51,.35)';
    } else {
      ctx.fillStyle = MID;
      ctx.fillText('квадрат ждёт жильца — первым', cx, cy - q.w * .03);
      ctx.fillStyle = LIME;
      ctx.fillText('заселится ring.js', cx, cy + q.w * .04);
    }
  } else if (app.phase === 'running') {
    drawRingTrial(cx, cy, q.w * .3);
  } else if (app.phase === 'result') {
    const k = Math.min(1, (app.now - app.result.t) / .4);
    ctx.fillStyle = `rgba(198,255,51,${((app.result.ok ? .16 : .05) * (1 - k)).toFixed(3)})`;
    roundRectPath(q.x, q.y, q.w, q.h, 12); ctx.fill();
    ctx.fillStyle = app.result.ok ? LIME : MID;
    ctx.font = `600 ${Math.max(16, q.w * .07)}px monospace`;
    ctx.fillText(app.result.ok ? 'УСПЕХ' : 'МИМО', cx, cy - q.w * .04);
    ctx.font = `${Math.max(11, q.w * .04)}px monospace`;
    ctx.fillText(app.result.timeMs + ' мс', cx, cy + q.w * .05);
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

function drawRingTrial(cx, cy, R) {
  const tr = app.trial;
  ctx.fillStyle = 'rgba(198,255,51,.16)';
  wedge(cx, cy, R, -Math.PI/2 - tr.half, -Math.PI/2 + tr.half); ctx.fill();
  ctx.strokeStyle = DIM; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
  ctx.fillStyle = LIME;
  dot(cx + Math.cos(tr.angle) * R, cy + Math.sin(tr.angle) * R, 5);
  const left = 1 - Math.min(1, (app.now - tr.t0) / 4);
  ctx.fillStyle = MID;
  ctx.fillRect(cx - R, cy + R + 16, R * 2 * left, 4);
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
  if (app.phase === 'running' && app.trial) {
    app.trial.angle += app.trial.speed * dt;
    if (app.now - app.trial.t0 > 4) finish(false);   // дедлайн
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
