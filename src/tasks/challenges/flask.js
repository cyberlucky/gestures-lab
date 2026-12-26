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
const VW = 236, VH = 321;

// внешний контур, единицы viewBox
const CAP   = { x1: 72, x2: 164, y1: 6, y2: 21, r: 7 };  // бортик
const NECK  = { xl: 80, xr: 156, yCone: 95 };            // горло
const CONE  = { bl: 10, br: 226, yBot: 292 };            // конус
const FLOOR = { y: 318, r: 28 };                         // дно
const WALL_T = 9;                                        // толщина стенки, ед. viewBox

const SLOPE = (CONE.br - NECK.xr) / (CONE.yBot - NECK.yCone);   // 0.3553
// вершины внешних нижних углов (остриё до скругления)
const VOUT = { lx: NECK.xl - SLOPE * (FLOOR.y - NECK.yCone), rx: NECK.xr + SLOPE * (FLOOR.y - NECK.yCone) };

// внутренняя полость = внешний контур, смещённый внутрь на WALL_T
const CAV = {
  xl: NECK.xl + WALL_T, xr: NECK.xr - WALL_T,          // 89 / 147
  yCone: NECK.yCone + WALL_T * Math.sqrt(1 + SLOPE * SLOPE), // ~98.0
  r: FLOOR.r - WALL_T,                                  // 19
};
CAV.vLx = CAV.xl - SLOPE * (FLOOR.y - WALL_T - CAV.yCone);    // ~13.5
CAV.vRx = CAV.xr + SLOPE * (FLOOR.y - WALL_T - CAV.yCone);    // ~222.5
CAV.yBot = FLOOR.y - WALL_T;                                  // 309

// полуширина полости справа на высоте y (svg-единицы)
function innerXR(y) {
  if (y <= CAV.yCone) return CAV.xr;
  return Math.min(CAV.vRx, CAV.xr + (y - CAV.yCone) * SLOPE);
}
function innerXL(y) { return VW - innerXR(y); }
// полуширина ВНЕШНЕГО контура справа (для пены, стекающей по стенкам)
function outerXR(y) {
  if (y <= NECK.yCone) return NECK.xr;
  return Math.min(VOUT.rx, NECK.xr + (y - NECK.yCone) * SLOPE);
}
function outerXL(y) { return VW - outerXR(y); }

// вписываем viewBox в прямоугольник рисования без искажения пропорций
function fit(r) {
  const s = Math.min(r.w / VW, r.h / VH);
  return { s, ox: r.x + (r.w - VW * s) / 2, oy: r.y + (r.h - VH * s) / 2 };
}
const XS = (v, f) => f.ox + v * f.s;
const YS = (v, f) => f.oy + v * f.s;

// внешний контур колбы (замкнутый), скругления через arcTo — как в SVG
function flaskPath(ctx, f) {
  const c = CAP.r, R = FLOOR.r;
  ctx.beginPath();
  ctx.moveTo(XS(CAP.x1, f), YS(CAP.y2, f));                       // низ бортика слева
  ctx.lineTo(XS(CAP.x1, f), YS(CAP.y1 + c, f));
  ctx.arcTo(XS(CAP.x1, f), YS(CAP.y1, f), XS(CAP.x1 + c, f), YS(CAP.y1, f), c * f.s);
  ctx.lineTo(XS(CAP.x2 - c, f), YS(CAP.y1, f));
  ctx.arcTo(XS(CAP.x2, f), YS(CAP.y1, f), XS(CAP.x2, f), YS(CAP.y2, f), c * f.s);
  ctx.lineTo(XS(CAP.x2, f), YS(CAP.y2, f));
  ctx.lineTo(XS(NECK.xr, f), YS(CAP.y2, f));                      // к правой стенке горла
  ctx.lineTo(XS(NECK.xr, f), YS(NECK.yCone, f));                  // горло вниз
  // конус вправо-вниз + правый нижний угол (arcTo сам доводит линию до касательной)
  ctx.arcTo(XS(VOUT.rx, f), YS(FLOOR.y, f), XS(VOUT.lx + R, f), YS(FLOOR.y, f), R * f.s);
  // дно + левый нижний угол (next — точка на конусе)
  ctx.arcTo(XS(VOUT.lx, f), YS(FLOOR.y, f), XS(NECK.xl, f), YS(NECK.yCone, f), R * f.s);
  ctx.lineTo(XS(NECK.xl, f), YS(NECK.yCone, f));                  // конус влево-вверх
  ctx.lineTo(XS(NECK.xl, f), YS(CAP.y2, f));                      // горло вверх
  ctx.lineTo(XS(CAP.x1, f), YS(CAP.y2, f));                       // к бортику
  ctx.closePath();
}

// внутренняя полость; closeTop=true замыкает по-верху (для клипа и evenodd);
// continuePath=true добавляет подпуть к текущему пути (для заливки стекла)
function cavityPath(ctx, f, closeTop = false, continuePath = false) {
  const R = CAV.r;
  if (!continuePath) ctx.beginPath();
  ctx.moveTo(XS(CAV.xl, f), YS(CAP.y2, f));                       // верх полости слева
  ctx.lineTo(XS(CAV.xl, f), YS(CAV.yCone, f));
  ctx.arcTo(XS(CAV.vLx, f), YS(CAV.yBot, f), XS(CAV.vLx + R, f), YS(CAV.yBot, f), R * f.s);
  ctx.lineTo(XS(CAV.vRx - R, f), YS(CAV.yBot, f));                // внутреннее дно
  ctx.arcTo(XS(CAV.vRx, f), YS(CAV.yBot, f), XS(CAV.xr, f), YS(CAV.yCone, f), R * f.s);
  ctx.lineTo(XS(CAV.xr, f), YS(CAP.y2, f));                       // горло вверх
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
