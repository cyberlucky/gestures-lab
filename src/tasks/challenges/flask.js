// flask.js — колба: составной челлендж из трёх шагов. Полностью 2D, без WebGL.
// Рецепт из 3 шагов, шаг — одна из механик реестра. Любой налив поднимает уровень.
// Ошибка портит цвет: 2 порчи — взрыв, уровень выше 100% — переполнение.
// Исходы: win (сияние и искры), explode (вспышка и осколки), overflow (пена через край).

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
    const flaskW = rect.w * 0.30;
    const subRect = {
      x: rect.x + flaskW + pad,
      y: rect.y + rect.h * 0.12,
      w: rect.w - flaskW - pad * 2,
      h: rect.h * 0.74,
    };

    drawFlask2D(ctx, { x: rect.x, y: rect.y, w: flaskW, h: rect.h }, s);
    if (s.sub) {
      s.steps[s.idx].task.draw(ctx, subRect, s.sub);
      ctx.font = '12px monospace';
      ctx.fillStyle = 'rgba(198,255,51,.8)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(s.steps[s.idx].task.title, subRect.x + subRect.w / 2, subRect.y + subRect.h + 20);
    }
  },
};

// контур колбы Эрленмейера (координаты в долях r.w / r.h)
function flaskPath(ctx, r) {
  const P = [
    [0.40, 0.14], [0.60, 0.14], // горло
    [0.60, 0.44], [0.90, 0.90], // правая стенка на конус
    [0.10, 0.90],               // дно
    [0.40, 0.44],               // левая стенка
  ];
  ctx.beginPath();
  ctx.moveTo(r.x + P[0][0] * r.w, r.y + P[0][1] * r.h);
  for (let i = 1; i < P.length; i++)
    ctx.lineTo(r.x + P[i][0] * r.w, r.y + P[i][1] * r.h);
  ctx.closePath();
}

// полуширина стенки (в долях r.w) на высоте yy: конус от горла к дну
function halfAt(yy, r, cx) {
  const neckTop = r.y + .44 * r.h;
  const tt = Math.max(0, Math.min(1, (yy - neckTop) / (r.y + .90 * r.h - neckTop)));
  return (0.10 + 0.30 * tt) * r.w;
}

// --- колба: плоский 2D-стиль с неоном ---
function drawFlask2D(ctx, r, s) {
  const cx = r.x + r.w / 2;
  const bottom = r.y + 0.90 * r.h;
  const topLiq = r.y + 0.44 * r.h; // выше жидкость визуально не растёт
  const t = s.t;
  const win = s.outcome === 'win';
  const over = s.outcome === 'overflow';

  // ===== ВЗРЫВ: стекло скрыто, вспышка и разлёт осколков =====
  if (s.outcome === 'explode') {
    const k = s.outT;
    const flash = Math.exp(-k * 9);
    if (flash > .02) {
      const g = ctx.createRadialGradient(cx, r.y + r.h * .5, 0, cx, r.y + r.h * .5, r.w * 1.1);
      g.addColorStop(0, 'rgba(255,235,170,.95)');
      g.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.globalAlpha = flash * .9;
      ctx.fillStyle = g;
      ctx.fillRect(r.x - r.w, r.y, r.w * 3, r.h);
      ctx.globalAlpha = 1;
    }
    const fade = Math.max(0, 1 - Math.max(0, (k - .6) / .6));
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39996 + .7; // золотой угол: осколки не летят в лоб
      const dirX = Math.cos(a), dirY = Math.sin(a) * .75 + .35;
      const R = r.w * (.05 + k * (.9 + .4 * ((a * 7.31) % 1)));
      const x = cx + dirX * R;
      const y = r.y + r.h * .5 + dirY * R + 2.4 * k * k * r.h * .25; // гравитация
      const an = k * 5 + a * 4;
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
    return; // стекла больше нет
  }

  const wob = s.shake * Math.sin(s.t * 40) * 3; // тряска после налива

  // ===== сияние-лужица под дном =====
  const gg = ctx.createRadialGradient(cx, bottom, 0, cx, bottom, r.w * .55);
  gg.addColorStop(0, css(WALL, win ? .30 : .16));
  gg.addColorStop(1, css(WALL, 0));
  ctx.fillStyle = gg;
  ctx.beginPath();
  ctx.ellipse(cx, bottom + 4, r.w * .48, r.h * .07, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(wob, 0);

  // ===== победа: ореол вокруг стекла =====
  if (win) {
    ctx.save();
    flaskPath(ctx, r);
    ctx.strokeStyle = css(WALL, .22 + .10 * Math.sin(t * 5));
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.restore();
  }

  // ===== стенка: толстая неоновая линия со свечением =====
  flaskPath(ctx, r);
  ctx.strokeStyle = css(WALL);
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(198,255,51,.8)';
  ctx.shadowBlur = win ? 18 : 10;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // ===== горловина: эллипс сверху =====
  ctx.beginPath();
  ctx.ellipse(r.x + .50 * r.w, r.y + .14 * r.h, .10 * r.w, .022 * r.h, 0, 0, Math.PI * 2);
  ctx.strokeStyle = css(WALL);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // ===== шкала на правой стенке =====
  ctx.strokeStyle = css(WALL, .55);
  ctx.fillStyle = css(WALL, .55);
  ctx.lineWidth = 1;
  ctx.font = '8px monospace';
  ctx.textAlign = 'right';
  for (let i = 1; i <= 4; i++) {
    const frac = i / 5;                       // 20 / 40 / 60 / 80 %
    const yy = bottom - (bottom - topLiq) * frac;
    const half = halfAt(yy, r, cx);
    const len = (i % 2 === 0) ? 10 : 6;       // каждый второй тик длинный
    ctx.beginPath();
    ctx.moveTo(cx + half - len, yy);
    ctx.lineTo(cx + half - 2, yy);
    ctx.stroke();
    if (i % 2 === 0) ctx.fillText(String(i * 20), cx + half - len - 4, yy + 3);
  }
  ctx.textAlign = 'left';

  // ===== жидкость с волной =====
  const level01 = Math.min(1, s.level / 100);
  const surf = bottom - (bottom - topLiq) * level01 + Math.sin(t * 3) * 2;

  ctx.save();
  flaskPath(ctx, r);
  ctx.clip();

  // тело жидкости
  ctx.beginPath();
  ctx.moveTo(r.x, surf);
  for (let px = 0; px <= r.w; px += 6)
    ctx.lineTo(r.x + px, surf + Math.sin(px * 0.09 + t * 5) * 2);
  ctx.lineTo(r.x + r.w, bottom);
  ctx.lineTo(r.x, bottom);
  ctx.closePath();
  ctx.fillStyle = css(s.color, .55);
  ctx.fill();

  // осадок: светящийся слой у дна
  const sg = ctx.createLinearGradient(0, bottom - r.h * .18, 0, bottom);
  sg.addColorStop(0, 'rgba(198,255,51,0)');
  sg.addColorStop(1, css(WALL, .35));
  ctx.fillStyle = sg;
  ctx.fillRect(r.x, bottom - r.h * .18, r.w, r.h * .18);

  // пузырьки: всегда видны, с зелёными ободками и разного размера
  const bubBoost = .6 + .4 * Math.min(1, s.shake * 2) + (win ? .4 : 0);
  const span = Math.max(1, bottom - surf + 10);
  for (let i = 0; i < 14; i++) {
    const speed = 18 + (i % 5) * 9;
    const by = bottom - ((t * speed + i * 37.7) % span);
    const bx = cx + Math.sin(i * 2.3 + t * 1.2 + i) * r.w * .26 * (i % 2 ? 1 : .6);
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

  // ===== ПЕНА: заливает всё выше поверхности =====
  if (over) {
    ctx.fillStyle = 'rgba(240,255,235,.92)';
    ctx.fillRect(r.x, surf - r.h * .45, r.w, r.h * .5);
    // пузыри в пене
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

  // ===== ПЕНА: купол над горлом и струи по внешним стенкам =====
  if (over) {
    const spill = Math.min(s.outT, 1.4) / 1.4; // 0..1
    const spillLen = spill * r.h * .55;
    ctx.fillStyle = 'rgba(240,255,235,.9)';
    // купол над горлом
    for (let i = 0; i < 7; i++) {
      const bx = cx + (i - 3) * r.w * .045;
      const by = r.y + .14 * r.h - 4 - Math.sin(t * 4 + i) * 3;
      ctx.beginPath();
      ctx.arc(bx, by, 5 + (i % 3) * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    // струи по обеим внешним стенкам
    [-1, 1].forEach(sgn => {
      for (let k = 0; k < 6; k++) {
        const yy = r.y + .15 * r.h + k * (spillLen / 6) + Math.sin(t * 4 + k * 1.3) * 3;
        if (yy > r.y + .15 * r.h + spillLen) break;
        const wx = cx + sgn * halfAt(yy, r, cx);
        ctx.beginPath();
        ctx.arc(wx + sgn * 2 + Math.sin(t * 3 + k) * 3, yy, 4 + (k % 3) * 2, 0, Math.PI * 2);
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
      const tw = Math.pow(Math.max(0, Math.sin(t * 5 + i * 1.7)), 24); // вспыхивают редко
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
    ctx.moveTo(r.x + .06 * r.w, topLiq);
    ctx.lineTo(r.x + .94 * r.w, topLiq);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // ===== проценты под дном =====
  ctx.fillStyle = css(WALL, .9);
  ctx.font = '12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(s.level)}%`, cx, bottom + 16);
  ctx.textAlign = 'left';

  ctx.restore();
}

// Оверлей больше не нужен (2D-версия). Пустышка оставлена, чтобы main.js не падал:
// можно удалить импорт и вызов hideFlaskOverlay() из main.js.
export function hideFlaskOverlay() {}
