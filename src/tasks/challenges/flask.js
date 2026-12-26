// flask.js — колба: составной челлендж из трёх шагов. Полностью 2D, без WebGL.
// Рецепт из 3 шагов, шаг — одна из механик реестра. Любой налив поднимает уровень.
// Ошибка портит цвет: 2 порчи — взрыв, уровень выше 100% — переполнение.
// Исходы: win (сияние и искры), explode (вспышка и осколки), overflow (пена через край).
//
// ГЕОМЕТРИЯ: профиль перенесён один в один с chemicalBottle.svg (viewBox 236×321).
// Рисуем в ТРИ слоя: (1) стекло — заливка между внешним и внутренним контуром
// плюс неоновый внешний штрих; (2) внутренняя стенка — offset внешнего контура
// на толщину WALL_T, тонкий штрих; (3) жидкость — клип по внутренней полости.

import { taskById } from '../index.js';

const START      = 30;              // стартовый уровень жидкости, %
const DOSE       = 18;              // сколько наливает любой шаг
const SPOILS_MAX = 2;               // столько испорченных наливов — взрыв
const SPOIL      = [90, 110, 40];   // болотный цвет порчи
const REAGENTS   = {
  ring:   [90, 200, 255],   // голубой
  arc:    [255, 170, 60],   // оранжевый
  sector: [200, 90, 255],   // сиреневый
  dual:   [90, 255, 160],   // мятный
};
const WALL = [198, 255, 51];        // неоновая стенка в стиле проекта

const lerp = (a, b, t) => a + (b - a) * t;
const mix  = (c1, c2, t) =>
  [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)].map(Math.round);
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const shuffle = arr => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};
const fail = (reason, s, now, kind = 'explode') =>
  ({ ok: false, timeMs: Math.round((now - s.t0) * 1000), reason, kind });

function ensure(s) {
  // под-задача спавнится лениво; в финале ничего не спавним
  if (s.sub === null && s.idx < s.steps.length && !s.outcome)
    s.sub = s.steps[s.idx].task.spawn(s.now ?? s.t0);
}

// шаг засчитан → налив, цвет, переход
function acceptStep(s, res, now) {
  s.sub = null;
  s.shake = 1;
  s.level += DOSE;
  if (res.ok) {
    s.color = mix(s.color, REAGENTS[s.steps[s.idx].id], 0.45);
    s.idx += 1;
    if (s.level > 100) { s.outcome = 'overflow'; s.outT = 0; return fail('переполнение', s, now, 'overflow'); }
    if (s.idx >= s.steps.length) {
      s.outcome = 'win'; s.outT = 0;
      return { ok: true, timeMs: Math.round((now - s.t0) * 1000) };
    }
    return null; // ждём следующий шаг
  }
  s.spoils += 1;
  s.color = mix(s.color, SPOIL, 0.5);
  if (s.spoils >= SPOILS_MAX) { s.outcome = 'explode'; s.outT = 0; return fail('взрыв', s, now, 'explode'); }
  return null; // тот же шаг заново
}

export const flask = {
  id: 'flask',
  title: 'колба',
  armedHint: 'выполни рецепт из 3 шагов:<br>ошибка портит цвет, 2 порчи — взрыв,<br>перелив через край — провал',
  deadline: 15,

  spawn(now) {
    const ids = shuffle(['ring', 'arc', 'sector', 'dual']).slice(0, 3);
    return {
      steps: ids.map(id => ({ id, task: taskById(id) })),
      idx: 0,
      sub: null,          // состояние текущего шага
      level: START,
      color: [70, 100, 130],
      spoils: 0,
      shake: 0,           // анимация встряхивания после налива
      t: 0,               // время для волны и пузырьков
      now,
      t0: now,
      outcome: null,      // 'win' | 'explode' | 'overflow'
      outT: 0,            // время с момента исхода
      pressed: false,
    };
  },

  press(s, now) {
    s.now = now;
    if (s.outcome) return;
    const fresh = !s.sub;   // этот клик только что заспавнил шаг
    ensure(s);
    if (fresh) return;      // стартовый клик шагу не передаём
    const t = s.steps[s.idx].task;
    if (t.judge) {          // «два клика» и подобные: судятся по нажатиям
      const v = t.judge(s.sub, now);
      if (v) return acceptStep(s, v, now);
      return;
    }
    t.press?.(s.sub, now);
    s.pressed = true;
  },

  release(s, now) {
    s.now = now;
    if (!s.sub || !s.pressed || s.outcome) return null;
    s.pressed = false;
    const t = s.steps[s.idx].task;
    const v = t.release?.(s.sub, now); // у judge-задач release нет — undefined ок
    if (!v) return null;
    return acceptStep(s, v, now);
  },

  step(s, dt) {
    s.now = (s.now ?? s.t0) + dt;
    s.t += dt;
    if (s.outcome) { s.outT += dt; return; }        // живём в финале
    if (s.now - s.t0 > 14.6) {                      // дедлайн тоже взрыв
      s.outcome = 'explode'; s.outT = 0; return;
    }
    s.shake = Math.max(0, s.shake - dt * 2);
    if (s.sub) s.steps[s.idx].task.step?.(s.sub, dt); // тик вниз в под-задачу
  },

  draw(ctx, rect, s) {
    ensure(s);
    const pad = 8;
    const baseW = rect.w * 0.30;

    // КОНЕЧНАЯ ФАЗА: колба плавно уезжает в центр арены и слегка вырастает.
    // ease-out cubic — быстрый старт, мягкая посадка. В 'explode' стекло скрыто
    // вспышкой и осколками, поэтому позицию не трогаем: пусть бахает на месте.
    const fin = (s.outcome === 'win' || s.outcome === 'overflow')
      ? Math.min(1, s.outT / 0.9)
      : 0;
    const ease = 1 - Math.pow(1 - fin, 3);
    const fw = lerp(baseW, rect.w * 0.34, ease);
    const fx = lerp(rect.x, rect.x + (rect.w - fw) / 2, ease);

    drawFlask2D(ctx, { x: fx, y: rect.y, w: fw, h: rect.h }, s);

    if (s.sub && !s.outcome) {
      const subRect = {
        x: rect.x + baseW + pad,
        y: rect.y + rect.h * 0.12,
        w: rect.w - baseW - pad * 2,
        h: rect.h * 0.74,
      };
      s.steps[s.idx].task.draw(ctx, subRect, s.sub);
      ctx.font = '12px monospace';
      ctx.fillStyle = 'rgba(198,255,51,.8)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(s.steps[s.idx].task.title, subRect.x + subRect.w / 2, subRect.y + subRect.h + 20);
    }
  },
};

// ============================================================
// ГЕОМЕТРИЯ — точный перенос из chemicalBottle.svg (236×321)
// ============================================================
// ============================================================
// ГЕОМЕТРИЯ — строится из path1.svg при загрузке модуля.
// Лента обводки разбирается сканлайнами (правило чёт-нечет):
// на каждой высоте находим внешние кромки и края полости.
// ============================================================
const VW = 236, VH = 321;

const PATH_D = "m 294.45126,424.4138 -88.70638,-0.13682 c 0,0 -32.08491,-1.63052 " +
  "-29.48803,-41.1925 8.74659,-18.54088 23.72598,-44.90079 23.72598,-44.90079 " +
  "l 60.71811,-115.31339 -0.43551,-101.13244 -8.55553,-0.0747 c 0,0 -11.97773," +
  "-8.79251 0.51024,-18.11339 3.604,-0.0334 7.33751,-0.0725 16.84995,-0.11176 " +
  "0.0546,8.69924 0.31981,121.79502 0.31981,121.79502 0,0 -78.34226,141.01482 " +
  "-83.06312,165.09175 0.72606,13.5982 5.64583,19.43041 17.59924,23.41018 " +
  "26.97068,0.20394 76.08204,1.62089 90.36318,1.52772 23.98928,-0.1565 " +
  "67.24607,0.0764 91.34278,0.27462 12.54797,-1.11592 30.25866,-17.92369 " +
  "6.40144,-52.83646 -19.86509,-38.59028 -71.82332,-137.58087 " +
  "-71.82332,-137.58087 0,0 0.32582,-108.70271 1.01993,-121.49047 " +
  "10.01226,-0.0313 12.91398,-0.39676 12.91398,-0.39676 0,0 13.2971,8.40607 " +
  "1.05143,18.6108 -7.91619,0.10254 -7.39843,0.25512 -7.39843,0.25512 " +
  "l -0.10582,101.07055 84.16722,159.52301 c 0,0 4.74518,35.64235 " +
  "-25.41534,41.03078 -31.43236,0.78724 -91.99196,0.69063 -91.99196,0.69063 z";

function parsePathD(d) {
  const toks = d.match(/[mlczMLCZ]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) || [];
  const pts = [];
  let cx = 0, cy = 0, cmd = '', nums = [];
  const need = { m: 2, l: 2, c: 6, z: 0 };
  const flush = () => {
    if (!need[cmd]) return;              // ← ФИКС: 'z' и пусто — вечный цикл без этой строки
    while (nums.length >= need[cmd]) {
      const n = nums.splice(0, need[cmd]);
      if (cmd === 'm' || cmd === 'l') { cx += n[0]; cy += n[1]; pts.push([cx, cy]); }
      else if (cmd === 'c') {
        const x0 = cx, y0 = cy;
        const c1x = x0 + n[0], c1y = y0 + n[1];
        const c2x = x0 + n[2], c2y = y0 + n[3];
        const ex = x0 + n[4], ey = y0 + n[5];
        for (let i = 1; i <= 32; i++) {
          const t = i / 32, u = 1 - t;
          pts.push([u*u*u*x0 + 3*u*u*t*c1x + 3*u*t*t*c2x + t*t*t*ex,
                    u*u*u*y0 + 3*u*u*t*c1y + 3*u*t*t*c2y + t*t*t*ey]);
        }
        cx = ex; cy = ey;
      }
    }
  };
  for (const tok of toks) {
    if (/[mlcz]/i.test(tok)) {
      flush();
      cmd = tok.toLowerCase(); nums = [];
      if (cmd === 'z' && pts.length) { pts.push([pts[0][0], pts[0][1]]); cx = pts[0][0]; cy = pts[0][1]; }
    } else nums.push(parseFloat(tok));
  }
  flush();
  return pts;
}

const RAW = parsePathD(PATH_D);

// нормализация: bbox пути → viewBox 236×321 (равномерный масштаб, по центру)
let mnX = 1e9, mxX = -1e9, mnY = 1e9, mxY = -1e9;
for (const p of RAW) {
  if (p[0] < mnX) mnX = p[0]; if (p[0] > mxX) mxX = p[0];
  if (p[1] < mnY) mnY = p[1]; if (p[1] > mxY) mxY = p[1];
}
const NSC = Math.min(VW / (mxX - mnX), VH / (mxY - mnY));
const NOX = (VW - (mxX - mnX) * NSC) / 2, NOY = (VH - (mxY - mnY) * NSC) / 2;
const POLY = RAW.map(p => [(p[0] - mnX) * NSC + NOX, (p[1] - mnY) * NSC + NOY]);

// --- сканлайны: пересечения полигона с горизонталью, пары чёт-нечет ---
const STEP = 0.5;                                   // шаг сканлайна, ед. viewBox
const Y_TOP = Math.floor(mnY === undefined ? 0 : 0); // заглушка не нужна — см. ниже
const P_TOP = Math.min(...POLY.map(p => p[1]));
const P_BOT = Math.max(...POLY.map(p => p[1]));
const N_ROWS = Math.ceil((P_BOT - P_TOP) / STEP) + 2;
const OUT_L = new Float64Array(N_ROWS).fill(NaN);
const OUT_R = new Float64Array(N_ROWS).fill(NaN);
const IN_L  = new Float64Array(N_ROWS).fill(NaN);
const IN_R  = new Float64Array(N_ROWS).fill(NaN);

const edges = [];
for (let i = 0; i < POLY.length; i++) {
  const a = POLY[i], b = POLY[(i + 1) % POLY.length];
  if (a[1] !== b[1]) edges.push([a, b]);
}

for (let r = 0; r < N_ROWS; r++) {
  const y = P_TOP + r * STEP + STEP / 2;   // центр строки — не режем вершину ровно
  const xs = [];
  for (const [a, b] of edges) {
    const y1 = Math.min(a[1], b[1]), y2 = Math.max(a[1], b[1]);
    if (y >= y1 && y < y2) {
      const x = a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
      xs.push(x);
    }
  }
  if (xs.length < 2) continue;
  xs.sort((p, q) => p - q);
  OUT_L[r] = xs[0];
  OUT_R[r] = xs[xs.length - 1];
  if (xs.length >= 4) {
    // полость — промежуток между парами, содержащий ось колбы
    const cMid = (OUT_L[r] + OUT_R[r]) / 2;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i] < cMid && cMid < xs[i + 1]) { IN_L[r] = xs[i]; IN_R[r] = xs[i + 1]; }
    }
  }
}

// значения с интерполяцией между строками; NaN тянем как есть
function atY(arr, y) {
  if (y < P_TOP || y > P_BOT) return NaN;
  const t = (y - P_TOP) / STEP;
  const i = Math.max(0, Math.min(N_ROWS - 2, Math.floor(t)));
  const fr = Math.max(0, Math.min(1, t - i));
  const a = arr[i], b = arr[i + 1];
  if (isNaN(a) || isNaN(b)) return isNaN(a) ? b : a;
  return a + (b - a) * fr;
}

// --- справочные величины: верх/низ контуров, плечи конусов ---
function shoulderY(arr, side) {
  // первая строка, где кромка начала уходить вбок от горла (плечо конуса)
  const first = [];
  for (let r = 0; r < N_ROWS; r++) if (!isNaN(arr[r])) first.push(r);
  if (!first.length) return P_TOP;
  const r0 = first[0], v0 = arr[r0];
  for (const r of first) {
    if (Math.abs(arr[r] - v0) > 2) return P_TOP + r * STEP;
  }
  return P_TOP + r0 * STEP;
}

const CAV_TOP = P_TOP + (() => { for (let r = 0; r < N_ROWS; r++) if (!isNaN(IN_L[r])) return r * STEP; return 0; })();
const CAV_BOT = P_BOT;   // низ полости совпадает с низом ленты по сканлайну
const OUT_SHOULDER = shoulderY(OUT_R);
const CAV_SHOULDER = shoulderY(IN_R);

// имена, на которые опирается остальной файл
const CAP   = { x1: (OUT_L[0] + OUT_R[0]) / 2, x2: (OUT_L[0] + OUT_R[0]) / 2, y1: P_TOP, y2: CAV_TOP };
const NECK  = { xl: 0, xr: 0, yCone: OUT_SHOULDER };
const FLOOR = { y: P_BOT, r: 0 };
const CAV   = { xl: 0, xr: 0, yCone: CAV_SHOULDER, yBot: CAV_BOT, r: 0, vLx: 0, vRx: 0 };

function innerXR(y) { const v = atY(IN_R, y); return isNaN(v) ? atY(OUT_R, Math.max(P_TOP, Math.min(P_BOT, y))) : v; }
function innerXL(y) { const v = atY(IN_L, y); return isNaN(v) ? atY(OUT_L, Math.max(P_TOP, Math.min(P_BOT, y))) : v; }
function outerXR(y) { const v = atY(OUT_R, y); return isNaN(v) ? (y < P_TOP ? OUT_R[0] : OUT_R[N_ROWS - 1]) : v; }
function outerXL(y) { const v = atY(OUT_L, y); return isNaN(v) ? (y < P_TOP ? OUT_L[0] : OUT_L[N_ROWS - 1]) : v; }

// вписываем viewBox в прямоугольник рисования без искажения пропорций
function fit(r) {
  const s = Math.min(r.w / VW, r.h / VH);
  return { s, ox: r.x + (r.w - VW * s) / 2, oy: r.y + (r.h - VH * s) / 2 };
}
const XS = (v, f) => f.ox + v * f.s;
const YS = (v, f) => f.oy + v * f.s;

// внешний контур: левая кромка вниз, дно, правая кромка вверх, замыкание
function flaskPath(ctx, f) {
  ctx.beginPath();
  let first = true;
  for (let r = 0; r < N_ROWS; r++) {
    if (isNaN(OUT_L[r])) continue;
    const x = XS(OUT_L[r], f), y = YS(P_TOP + r * STEP, f);
    first ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    first = false;
  }
  for (let r = N_ROWS - 1; r >= 0; r--) {
    if (isNaN(OUT_R[r])) continue;
    ctx.lineTo(XS(OUT_R[r], f), YS(P_TOP + r * STEP, f));
  }
  ctx.closePath();
}

// полость: замкнутая; closeTop=true замыкает по-верху; continuePath — без beginPath
function cavityPath(ctx, f, closeTop = false, continuePath = false) {
  if (!continuePath) ctx.beginPath();
  let first = true;
  for (let r = 0; r < N_ROWS; r++) {
    if (isNaN(IN_L[r])) continue;
    const x = XS(IN_L[r], f), y = YS(P_TOP + r * STEP, f);
    first ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    first = false;
  }
  for (let r = N_ROWS - 1; r >= 0; r--) {
    if (isNaN(IN_R[r])) continue;
    ctx.lineTo(XS(IN_R[r], f), YS(P_TOP + r * STEP, f));
  }
  if (closeTop) ctx.closePath();
}

// --- колба: плоский 2D-стиль с неоном, три слоя ---
function drawFlask2D(ctx, r, s) {
  const f = fit(r);
  const k = f.s;                                    // масштаб svg → экран
  const cx = XS((CAP.x1 + CAP.x2) / 2, f);          // 118 в viewBox
  const botIn  = YS(CAV.yBot, f);                   // внутреннее дно
  const botOut = YS(FLOOR.y, f);
  const topLiq = YS(CAP.y2, f);                     // жидкость растёт до горла
  const t = s.t;
  const win  = s.outcome === 'win';
  const over = s.outcome === 'overflow';

  // ===== ВЗРЫВ: стекло скрыто, вспышка и разлёт осколков =====
  if (s.outcome === 'explode') {
    const kk = s.outT;
    const flash = Math.exp(-kk * 9);
    if (flash > .02) {
      const g = ctx.createRadialGradient(cx, botOut - r.h * .3, 0, cx, botOut - r.h * .3, r.w * 1.1);
      g.addColorStop(0, 'rgba(255,235,170,.95)');
      g.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.globalAlpha = flash * .9;
      ctx.fillStyle = g;
      ctx.fillRect(r.x - r.w, r.y, r.w * 3, r.h);
      ctx.globalAlpha = 1;
    }
    const fade = Math.max(0, 1 - Math.max(0, (kk - .6) / .6));
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39996 + .7;
      const dirX = Math.cos(a), dirY = Math.sin(a) * .75 + .35;
      const R = r.w * (.05 + kk * (.9 + .4 * ((a * 7.31) % 1)));
      const x = cx + dirX * R;
      const y = botOut - r.h * .3 + dirY * R + 2.4 * kk * kk * r.h * .25;
      const an = kk * 5 + a * 4;
      const size = r.w * (.04 + .025 * ((a * 13.7) % 1));
      ctx.save();
      ctx.globalAlpha = fade * .85;
      ctx.translate(x, y);
      ctx.rotate(an);
      ctx.beginPath();
      ctx.moveTo(-size, size * .7); ctx.lineTo(size, size * .4); ctx.lineTo(0, -size);
      ctx.closePath();
      ctx.fillStyle = css(WALL);
      ctx.fill();
      ctx.restore();
    }
    return;
  }

  const wob = s.shake * Math.sin(s.t * 40) * 3;

  // ===== сияние-лужица под дном =====
  const gg = ctx.createRadialGradient(cx, botOut, 0, cx, botOut, r.w * .55);
  gg.addColorStop(0, css(WALL, win ? .30 : .16));
  gg.addColorStop(1, css(WALL, 0));
  ctx.fillStyle = gg;
  ctx.beginPath();
  ctx.ellipse(cx, botOut + 4, r.w * .48, r.h * .07, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(wob, 0);

  // ===== победа: ореол вокруг стекла =====
  if (win) {
    ctx.save();
    flaskPath(ctx, f);
    ctx.strokeStyle = css(WALL, .22 + .10 * Math.sin(t * 5));
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.restore();
  }

  // ===== СЛОЙ 1: стекло — заливка между внешним и внутренним контуром =====
  flaskPath(ctx, f);
  cavityPath(ctx, f, true, true);        // второй подпуть того же пути для evenodd
  ctx.fillStyle = css(WALL, .07);
  ctx.fill('evenodd');

  // ===== СЛОЙ 1: неоновый внешний штрих =====
  flaskPath(ctx, f);
  ctx.strokeStyle = css(WALL);
  ctx.lineWidth = Math.max(1.5, 3 * k);
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(198,255,51,.8)';
  ctx.shadowBlur = win ? 18 : 10;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // ===== СЛОЙ 2: внутренняя стенка =====
  cavityPath(ctx, f, false);
  ctx.strokeStyle = css(WALL, .35);
  ctx.lineWidth = Math.max(1, 1.5 * k);
  ctx.stroke();

  // ===== шкала на внутренней стенке =====
  ctx.strokeStyle = css(WALL, .55);
  ctx.fillStyle = css(WALL, .55);
  ctx.lineWidth = 1;
  ctx.font = '8px monospace';
  ctx.textAlign = 'right';
  for (let i = 1; i <= 4; i++) {
    const frac = i / 5;                       // 20 / 40 / 60 / 80 %
    const ySvg = CAV.yBot - (CAV.yBot - CAV.yCone) * frac;
    const yy = YS(ySvg, f);
    const xw = XS(innerXR(ySvg), f);
    const len = (i % 2 === 0) ? 10 : 6;
    ctx.beginPath();
    ctx.moveTo(xw - len, yy);
    ctx.lineTo(xw - 2, yy);
    ctx.stroke();
    if (i % 2 === 0) ctx.fillText(String(i * 20), xw - len - 4, yy + 3);
  }
  ctx.textAlign = 'left';

  // ===== СЛОЙ 3: жидкость — клип по внутренней полости =====
  const level01 = Math.min(1, s.level / 100);
  const surf = botIn - (botIn - topLiq) * level01 + Math.sin(t * 3) * 2;

  ctx.save();
  cavityPath(ctx, f, true);
  ctx.clip();

  // тело жидкости
  ctx.beginPath();
  const xlS = XS(innerXL(CAV.yBot), f);
  const xrS = XS(innerXR(CAV.yBot), f);
  ctx.moveTo(xlS, surf);
  for (let px = 0; px <= r.w; px += 6)
    ctx.lineTo(r.x + px, surf + Math.sin(px * 0.09 + t * 5) * 2);
  ctx.lineTo(xrS, botIn);
  ctx.lineTo(xlS, botIn);
  ctx.closePath();
  ctx.fillStyle = css(s.color, .55);
  ctx.fill();

  // осадок: светящийся слой у дна
  const sg = ctx.createLinearGradient(0, botIn - r.h * .18, 0, botIn);
  sg.addColorStop(0, 'rgba(198,255,51,0)');
  sg.addColorStop(1, css(WALL, .35));
  ctx.fillStyle = sg;
  ctx.fillRect(r.x, botIn - r.h * .18, r.w, r.h * .18);

  // пузырьки
  const bubBoost = .6 + .4 * Math.min(1, s.shake * 2) + (win ? .4 : 0);
  const span = Math.max(1, botIn - surf + 10);
  for (let i = 0; i < 14; i++) {
    const speed = 18 + (i % 5) * 9;
    const by = botIn - ((t * speed + i * 37.7) % span);
    const bySvg = (by - f.oy) / f.s;
    const half = (innerXR(bySvg) - innerXL(bySvg)) / 2 * f.s;
    const bx = cx + Math.sin(i * 2.3 + t * 1.2 + i) * half * .7;
    const br = 2 + (i % 4) * 1.6;
    const a = Math.min(1, (.5 + .3 * Math.sin(t * 3 + i)) * bubBoost);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.strokeStyle = css(WALL, a * .8);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = `rgba(255,255,255,${(a * .35).toFixed(3)})`;
    ctx.fill();
  }

  // победа: пульсирующее свечение изнутри
  if (win) {
    ctx.fillStyle = css(WALL, .10 + .08 * Math.sin(t * 6));
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }

  // ===== ПЕНА: заливает всё выше поверхности (внутри) =====
  if (over) {
    ctx.fillStyle = 'rgba(240,255,235,.92)';
    ctx.fillRect(r.x, surf - r.h * .45, r.w, r.h * .5);
    for (let i = 0; i < 8; i++) {
      const bx = cx + Math.sin(i * 2.3 + t * 3) * r.w * .3;
      const by = surf - (i % 4) * r.h * .05 - Math.sin(t * 2 + i) * 4;
      const br = 3 + (i % 3) * 2;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  ctx.restore();

  // ===== ПЕНА: купол над бортиком и струи по внешним стенкам =====
  if (over) {
    const spill = Math.min(s.outT, 1.4) / 1.4;
    const spillLen = spill * r.h * .55;
    ctx.fillStyle = 'rgba(240,255,235,.9)';
    for (let i = 0; i < 7; i++) {
      const bx = cx + (i - 3) * r.w * .045;
      const by = YS(CAP.y1, f) - 4 - Math.sin(t * 4 + i) * 3;
      ctx.beginPath();
      ctx.arc(bx, by, 5 + (i % 3) * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    [-1, 1].forEach(sgn => {
      for (let kk = 0; kk < 6; kk++) {
        const ySvg = NECK.yCone + kk * (spillLen / 6 / f.s) + Math.sin(t * 4 + kk * 1.3) * 3 / f.s;
        const yy = YS(ySvg, f);
        if (yy > YS(NECK.yCone, f) + spillLen) break;
        const wx = XS(sgn < 0 ? outerXL(ySvg) : outerXR(ySvg), f);
        ctx.beginPath();
        ctx.arc(wx + sgn * 2 + Math.sin(t * 3 + kk) * 3, yy, 4 + (kk % 3) * 2, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  // ===== ПОБЕДА: искры-крестики вокруг колбы =====
  if (win) {
    for (let i = 0; i < 6; i++) {
      const a = t * .7 + i * 1.047;
      const rr = .34 + .06 * Math.sin(i * 2.3);
      const sx = cx + Math.cos(a) * rr * r.w;
      const sy = r.y + r.h * .5 + Math.sin(a) * rr * r.h * .9;
      const tw = Math.pow(Math.max(0, Math.sin(t * 5 + i * 1.7)), 24);
      if (tw < .05) continue;
      ctx.save();
      ctx.globalAlpha = tw;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      const L = 5;
      ctx.beginPath();
      ctx.moveTo(sx - L, sy); ctx.lineTo(sx + L, sy);
      ctx.moveTo(sx, sy - L); ctx.lineTo(sx, sy + L);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ===== линия перелива (100%) — только в рабочем состоянии =====
  if (!win && !over) {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(255,90,60,.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(XS(innerXL(CAV.yCone) + 6, f), topLiq);
    ctx.lineTo(XS(innerXR(CAV.yCone) - 6, f), topLiq);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // ===== проценты под дном =====
  ctx.fillStyle = css(WALL, .9);
  ctx.font = '12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(s.level)}%`, cx, botOut + 16);
  ctx.textAlign = 'left';

  ctx.restore();
}

// ===== значок бутылки для витрины (main.js) =====
// Та же геометрия, что и в арене: внешний контур, полость, уровень жидкости.
export function drawBottleIcon(ctx, x, y, size, level = 30) {
  const h = size * VH / VW;
  const f = fit({ x, y, w: size, h });
  const k = f.s;
  const cx = XS(118, f);
  const botIn = YS(CAV.yBot, f);
  const topLiq = YS(CAP.y2, f);

  // стекло между контурами
  flaskPath(ctx, f);
  cavityPath(ctx, f, true, true);
  ctx.fillStyle = css(WALL, .07);
  ctx.fill('evenodd');
  // внешний неоновый контур
  flaskPath(ctx, f);
  ctx.strokeStyle = css(WALL);
  ctx.lineWidth = Math.max(1.2, 2.6 * k);
  ctx.lineJoin = 'round';
  ctx.stroke();
  // внутренняя стенка
  cavityPath(ctx, f, false);
  ctx.strokeStyle = css(WALL, .35);
  ctx.lineWidth = Math.max(.8, 1.2 * k);
  ctx.stroke();
  // жидкость
  const level01 = Math.min(1, level / 100);
  const surf = botIn - (botIn - topLiq) * level01;
  ctx.save();
  cavityPath(ctx, f, true);
  ctx.clip();
  ctx.fillStyle = css([70, 100, 130], .55);
  ctx.beginPath();
  ctx.moveTo(XS(innerXL(CAV.yBot), f), surf);
  ctx.lineTo(XS(innerXR(CAV.yBot), f), surf);
  ctx.lineTo(XS(innerXR(CAV.yBot), f), botIn);
  ctx.lineTo(XS(innerXL(CAV.yBot), f), botIn);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Оверлей больше не нужен (2D-версия). Пустышка оставлена, чтобы main.js не падал:
// можно удалить импорт и вызов hideFlaskOverlay() из main.js.
export function hideFlaskOverlay() {}
