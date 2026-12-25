// Два стика: два коротких удара подряд, каждый по своей точке.
const TAU = Math.PI * 2;
const MAX_HOLD = 0.3; // удар короче — иначе это зажим, не стик
const MAX_GAP  = 0.6; // максимальная пауза между ударами

export const dual = {
  id: 'dual',
  title: 'два стика',
  armedHint: 'два коротких удара подряд:<br>по яркой точке, затем по следующей',
  deadline: 2.5,

  spawn(now) {
    return {
      // порядок точек фиксированный: первая — верх-право, вторая — низ-лево
      dots: [
        { a: -Math.PI * (0.45 + Math.random() * 0.25), r: 0.55 + Math.random() * 0.15, hit: false },
        { a:  Math.PI * (0.30 + Math.random() * 0.25), r: 0.45 + Math.random() * 0.15, hit: false },
      ],
      idx: 0,
      holdT0: null,
      lastHit: null,
      t0: now,
    };
  },

  press(s, now) { if (s.holdT0 === null) s.holdT0 = now; },

  release(s, now) {
    if (s.holdT0 === null) return null;
    const hold = now - s.holdT0;
    s.holdT0 = null;
    if (hold > MAX_HOLD)
      return { ok: false, timeMs: Math.round((now - s.t0) * 1000), reason: 'зажал вместо удара' };
    if (s.lastHit !== null && now - s.lastHit > MAX_GAP)
      return { ok: false, timeMs: Math.round((now - s.t0) * 1000), reason: 'пауза затянулась' };

    s.dots[s.idx].hit = true;
    s.lastHit = now;
    s.idx += 1;
    if (s.idx < s.dots.length) return null; // ждём второй удар
    return { ok: true, timeMs: Math.round((now - s.t0) * 1000) };
  },

  step() { /* judging только в release */ },

  draw(ctx, rect, s) {
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const R = Math.min(rect.w, rect.h) * 0.38;

    // пунктирная арена, как на картинке
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.setLineDash([6, 7]);
    ctx.strokeStyle = 'rgba(198,255,51,.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    s.dots.forEach((d, i) => {
      const x = cx + Math.cos(d.a) * R * d.r;
      const y = cy + Math.sin(d.a) * R * d.r;
      if (d.hit) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, TAU);
        ctx.fillStyle = 'rgba(198,255,51,.35)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, TAU); // кольцо-отметка: этот стик уже отработан
        ctx.strokeStyle = 'rgba(198,255,51,.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
        return;
      }
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, TAU);
      // активная точка яркая, ожидающая — приглушена
      ctx.fillStyle = i === s.idx ? '#c6ff33' : 'rgba(198,255,51,.45)';
      ctx.fill();
    });
  },
};