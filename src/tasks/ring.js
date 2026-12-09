// Кольцо-прицел: маркер крутится, попади в сектор у 12 часов.
const TAU = Math.PI * 2;
const angDiff = (a, b) => {
  let d = (a - b) % TAU;
  if (d >  Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

export const ring = {
  id: 'ring',
  title: 'кольцо-прицел',
  armedHint: 'нажми, чтобы начать',

  spawn(now) {
    return {
      angle: Math.random() * TAU,
      speed: 2.0 + Math.random() * 0.8,
      half:  0.42,
      t0: now,
    };
  },

  step(s, dt) { s.angle = (s.angle + s.speed * dt) % TAU; },

  judge(s, now) {
    const d = Math.abs(angDiff(s.angle, -Math.PI / 2));
    return { ok: d <= s.half, timeMs: Math.round((now - s.t0) * 1000) };
  },

  draw(ctx, rect, s) {
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const R = Math.min(rect.w, rect.h) * 0.36;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, -Math.PI/2 - s.half, -Math.PI/2 + s.half);
    ctx.closePath();
    ctx.fillStyle = 'rgba(198,255,51,.25)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.strokeStyle = 'rgba(198,255,51,.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const mx = cx + Math.cos(s.angle) * R, my = cy + Math.sin(s.angle) * R;
    ctx.beginPath();
    ctx.arc(mx, my, 5, 0, TAU);
    ctx.fillStyle = '#c6ff33';
    ctx.fill();
  },
};
