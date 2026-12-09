// Дуга-замер: держи A — маркер идёт по дуге, отпусти в сегменте.
const TAU = Math.PI * 2; // пропущенная константа
const A_L = Math.PI * 160 / 180; // левый конец дуги
const A_R = Math.PI * 20  / 180; // правый конец
const SPEED = 0.9; // доля пути в секунду

const angleOf = t => A_L - (A_L - A_R) * t;

export const arc = {
  id: 'arc',
  title: 'дуга',
  armedHint: 'удерживай A и отпусти в сегменте',
  deadline: 2,

  spawn(now) {
    return {
      target: 0.55 + Math.random() * 0.3, // центр сегмента
      half:   0.07,                       // полуширина сегмента
      pos:    0,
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

    // база
    ctx.beginPath();
    ctx.arc(cx, cy, R, A_R, A_L); // по часовой через низ
    ctx.strokeStyle = 'rgba(198,255,51,.45)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // сегмент
    const t0 = Math.max(0, s.target - s.half), t1 = Math.min(1, s.target + s.half);
    ctx.beginPath();
    ctx.arc(cx, cy, R, angleOf(t1), angleOf(t0));
    ctx.strokeStyle = 'rgba(198,255,51,.9)';
    ctx.lineWidth = 6;
    ctx.stroke();

    // маркер
    const a = angleOf(s.pos);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, 6, 0, TAU);
    ctx.fillStyle = '#c6ff33';
    ctx.fill();
  },
};
