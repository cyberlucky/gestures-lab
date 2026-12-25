// Сектор: держи A — сектор раскрывается от левого края, отпусти, когда накроешь точку.
const TAU = Math.PI * 2;
const A_L = -Math.PI * 160 / 180; // левый край раскрытия (верх-лево)
const A_R = -Math.PI * 20  / 180; // предел свипа (верх-право)
const SPEED = 0.9; // доля пути в секунду

const angleOf = t => A_L + (A_R - A_L) * t;

export const sector = {
  id: 'sector',
  title: 'сектор',
  armedHint: 'удерживай A и накрой точку сектором',
  deadline: 2,

  spawn(now) {
    return {
      target: 0.55 + Math.random() * 0.3, // угол точки
      half:   0.07,                       // допуск: попасть в ±7% свипа
      pos:    0,                          // текущее раскрытие сектора, 0..1
      holdT0: null,
      t0: now,
    };
  },

  press(s, now) { if (s.holdT0 === null) s.holdT0 = now; },

  release(s, now) {
    if (s.holdT0 === null) return null;
    s.holdT0 = null;
    const d = Math.abs(s.pos - s.target);
    return { ok: d <= s.half, timeMs: Math.round((now - s.t0) * 1000) };
  },

  step(s, dt) {
    if (s.holdT0 !== null) s.pos = Math.min(1, s.pos + SPEED * dt);
  },

  draw(ctx, rect, s) {
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const R = Math.min(rect.w, rect.h) * 0.38;

    // база: весь диапазон свипа
    ctx.beginPath();
    ctx.arc(cx, cy, R, A_L, A_R);
    ctx.strokeStyle = 'rgba(198,255,51,.45)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // сам сектор — заливка от центра до кромки
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, A_L, angleOf(s.pos));
    ctx.closePath();
    ctx.fillStyle = 'rgba(198,255,51,.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(198,255,51,.9)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // цель-точка на радиусе
    const ta = angleOf(s.target);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ta) * R, cy + Math.sin(ta) * R, 5, 0, TAU);
    ctx.fillStyle = '#fff';
    ctx.fill();

    // маркер кромки — движется вместе с сектором
    const ea = angleOf(s.pos);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ea) * R, cy + Math.sin(ea) * R, 6, 0, TAU);
    ctx.fillStyle = '#c6ff33';
    ctx.fill();
  },
};
