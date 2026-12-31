// flask.js — колба: точная SVG-геометрия + контроллер из flask_v9 (стик + кнопка A).
// База — оригинальная версия: геометрия chemicalBottle.svg, пузырьки, пена, шкала.
// Из flask_v9: синие каплевидные огоньки, стик/кнопка A, ручка при активной конфорке.
// Из flask_v10: три пробирки RGB-реагентов — активная льёт в колбу, цвет смешивается объёмно.
// Выбор целей: конфорка → колба → R → G → B, «A» по центру объекта, после нажатия исчезает.
// Наливание в горячую колбу даёт всплеск; пустая колба на огне накаляется — стекло трескается.
// Вау-пакет: цветные пузыри с колечками лопания, пена ярче, пар, вихрь и тряска колбы, взрыв стекла.
// Песочница: deadline = Infinity — общий автопровал витрины колбу не гасит.

import { events as bus } from '../../event-system.js';

const WALL = [198, 255, 51];         // неоновая стенка в стиле проекта
const LIME = '198,255,51';           // то же цветовое ядро строкой (для контроллера v9)
const BLUE = '90,170,255';           // пламя газа
const HEAT_STICK = 55;               // с этого нагрева пузырьки начинают липнуть пеной
const FOAM_MAX = 34;                 // сколько пенных пузырей держим у горла
const POUR_RATE = 9;                 // скорость наливания, %/с
const CRACK_AT = [55, 75, 90];       // пороги накала стекла: трещины
const STEAM_RATE = 7;                // густота пара над кипящей колбой
const EXPLODE_AT = 100;              // накал стекла: взрыв
const SHATTER_HOT = 65;              // налив холодного в раскалённое стекло — взрыв

// порядок выбора: конфорка → колба → R → G → B (листается по кругу)
const TARGETS = ['burner', 'flask', 'tube0', 'tube1', 'tube2'];
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clamp01 = v => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) =>
  [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)].map(Math.round);
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
/* ============================================================
   ГЕЙМПАД: flask слушает шину напрямую (витрина координаты в press
   не передаёт, поэтому события стика и кнопок приходят отсюда).
   ============================================================ */
let live = null;      // активное состояние колбы (последний spawn)
let lastCtx = null;   // для пересчёта координат указателя

export function setLive(s) { live = s; }

bus.on('stick:moved', ({ x, y }) => {
  if (!live) return;
  live.stickX = clamp(x, -1, 1);
  live.stickY = clamp(y, -1, 1);
  live.lastStickT = live.t;
  if (live.active) return;      // стик занят активной целью: конфорка, колба, налив
  // флик по вертикали: один шаг выбора за движение от нейтрали
  if (Math.abs(y) > .55 && !live.flick) {
    live.flick = true;
    const dir = y < 0 ? 1 : -1;              // вверх — следующая, вниз — предыдущая
    const i = (TARGETS.indexOf(live.sel) + dir + TARGETS.length) % TARGETS.length;
    live.sel = TARGETS[i];
  }
  if (Math.abs(y) < .3) live.flick = false;  // стик вернулся к нейтрали — готов к новому флику
});

bus.on('button:pressed', (b) => {
  if (!live) return;
  if (live.boomed) { if (b.name === 'A') restartFlask(live); return; }   // после взрыва A — рестарт
  if (b.name === 'A' && live.sel) live.active = live.active === live.sel ? null : live.sel;
  // крестовина листает цели только пока ни одна не активна
  else if (!live.active && (b.name === 'Up' || b.name === 'Down')) {
    const dir = b.name === 'Up' ? 1 : -1;
    const i = (TARGETS.indexOf(live.sel) + dir + TARGETS.length) % TARGETS.length;
    live.sel = TARGETS[i];
  }
});

bus.on('pointer:down', (p) => {
  if (!live || !lastCtx) return;
  const r = lastCtx.canvas.getBoundingClientRect();
  const pt = {
    x: p.x <= 1.001 ? p.x * r.width : p.x,
    y: p.y <= 1.001 ? p.y * r.height : p.y,
  };
  const ui = live.ui || {};
  const near = (z, k) => z && ((pt.x - z.cx) ** 2 + (pt.y - z.cy) ** 2) <= (z.r * k) ** 2;
  if (live.boomed) { restartFlask(live); return; }   // после взрыва клик = рестарт

  if (near(ui.aBtn, 1.4)) {
    if (live.sel) live.active = live.active === live.sel ? null : live.sel;
    return;
  }
  if (near(ui.iconBurner, 1.6)) { live.sel = 'burner'; live.active = 'burner'; return; }
  if (near(ui.iconPour, 1.6)) {   // иконка «наливание»: активирует выбранную пробирку
    if (live.sel && live.sel.startsWith('tube')) live.active = live.active === live.sel ? null : live.sel;
    return;
  }
  if (live.active === 'burner' && near(ui.knob, 1.7)) {
    // клик у ручки поворачивает её в сторону клика
    let a = Math.atan2(pt.y - ui.knob.cy, pt.x - ui.knob.cx) * 180 / Math.PI;
    a = Math.max(-90, Math.min(180, a));       // диапазон газовой плиты: 270°
    live.knob.angle = Math.round(a);
    live.knob.heat = Math.round((a + 90) / 270 * 100);
    return;
  }
  // клик по колбе: выбор цели, повторный клик по выбранной — активация
  const fl = ui.flask;
  if (fl && pt.x >= fl.x && pt.x <= fl.x + fl.w && pt.y >= fl.y && pt.y <= fl.y + fl.h) {
    if (live.sel === 'flask') live.active = live.active === 'flask' ? null : 'flask';
    else live.sel = 'flask';
    return;
  }
  // клик по пробирке: выбор цели, повторный клик по выбранной — активация
  for (let i = 0; i < live.tubes.length; i++) {
    const h = live.tubes[i].hit;
    if (h && pt.x >= h.x && pt.x <= h.x + h.w && pt.y >= h.y && pt.y <= h.y + h.h) {
      if (live.sel === `tube${i}`) live.active = live.active === live.sel ? null : `tube${i}`;
      else live.sel = `tube${i}`;
      return;
    }
  }
  // клик мимо всего — сняли активацию, вернулись к выбору
  if (live.active) live.active = null;
});

/* ============================================================
   СОСТОЯНИЕ И ЖИЗНЕННЫЙ ЦИКЛ
   ============================================================ */
function makeState(now) {
  return {
    level: 0,           // старт: колба пуста — сначала наливаем
    color: [70, 100, 130],
    shake: 0,           // анимация встряхивания (пригодится заливке)
    t: 0,               // время для волны и пузырьков
    now,
    t0: now,
    heat: 0,            // входящий нагрев колбы (сглаженный, 0..100)
    bubbles: [],        // пузырьки в svg-координатах полости
    foam: [],           // пена у горлышка
    steam: [],          // пар над кипящей колбой
    rings: [],          // колечки лопнувших пузырьков
    vortex: [],         // завихрение при встряхивании
    shards: null,       // осколки взрыва
    boomed: false, boomT: 0,
    tubes: [            // пробирки RGB-реагентов справа
      { lvl: 60, col: [255, 59, 48],  hit: null },   // красный
      { lvl: 60, col: [48, 209, 88],  hit: null },   // зелёный
      { lvl: 60, col: [10, 132, 255], hit: null },   // синий
    ],
    spawnAcc: 0,        // аккумулятор спавна пузырьков
    wPhase: 0,          // накопленная фаза волны (интеграл скорости, без скачков)
    splash: 0,          // всплеск при наливании в горячую колбу (0..1)
    glassHeat: 0,       // накал пустого стекла (0..100) — выше нормы растёт медленно остывая
    cracks: [],         // трещины стекла: массивы точек [x,y] в svg-координатах
    knob: { angle: -90, heat: 0, disp: -90, hit: null },   // disp — плавно догоняет angle
    sel: 'burner', active: null,
    flick: false,       // стик «в движении» — флик срабатывает один раз за наклон
    stickX: 0, stickY: 0, lastStickT: 0,
    ui: {},             // хит-зоны: stick, aBtn, iconBurner, iconPour, knob
  };
}

function stepScene(s, dt) {
  s.t += dt;
  s.now = (s.now ?? s.t0) + dt;

  // если стик молчит дольше 0.35 с — считаем его отпущенным
  if (s.t - s.lastStickT > .35) { s.stickX = 0; s.stickY = 0; }

  // активная конфорка: стик вверх греет, вниз гасит
  if (s.active === 'burner' && s.stickY < -.4) s.knob.heat = clamp(s.knob.heat + 70 * dt, 0, 100);
  else if (s.active === 'burner' && s.stickY > .4) s.knob.heat = clamp(s.knob.heat - 70 * dt, 0, 100);
  // ручка всегда показывает текущий нагрев (источник истины — knob.heat)
  s.knob.angle = clamp(-90 + s.knob.heat * 2.7, -90, 180);
  // плавная анимация: disp догоняет angle (быстро в начале хода, мягко доезжает в конце)
  s.knob.disp += (s.knob.angle - s.knob.disp) * Math.min(1, dt * 12);
  if (Math.abs(s.knob.angle - s.knob.disp) < 0.2) s.knob.disp = s.knob.angle; // докрутка до точки

  // инерция нагрева: колба набирает и отдаёт тепло не мгновенно
  s.heat += (s.knob.heat - s.heat) * Math.min(1, dt * 1.6);
  if (Math.abs(s.heat - s.knob.heat) < 0.5) s.heat = s.knob.heat;

  s.wPhase += (4 + (s.heat / 100) * 9 + s.splash * 7) * dt;   // скорость волны от нагрева и всплеска

  // наливание: активная пробирка льёт в колбу, цвет смешивается объёмно
  if (s.active && s.active.startsWith('tube')) {
    const tb = s.tubes[+s.active.slice(4)];
    if (tb && tb.lvl > 0 && s.level < 100) {
      if (s.glassHeat >= SHATTER_HOT) s.glassHeat = EXPLODE_AT;  // холодное в раскалённое стекло
      const got = Math.min(POUR_RATE * dt, tb.lvl, 100 - s.level);
      const k = got / (s.level + got);          // вес налитого в новом объёме
      s.color = mix(s.color, tb.col, k);
      s.level += got;
      tb.lvl -= got;
      if (s.heat > 40) s.splash = Math.min(1, s.splash + dt * 1.4);  // всплеск в горячей колбе
    }
  }
  s.splash = Math.max(0, s.splash - dt * 0.8);  // всплеск гаснет за секунду-полторы

  // накал пустого стекла: тепло некуда девать — стекло копит жар
  if (s.level <= 0.5 && s.heat > 0) {
    s.glassHeat = Math.min(100, s.glassHeat + dt * (s.heat / 100) * 5);
    for (let i = 0; i < CRACK_AT.length; i++)
      if (s.glassHeat >= CRACK_AT[i] && s.cracks.length <= i) s.cracks.push(makeCrack());
  } else {
    s.glassHeat = Math.max(0, s.glassHeat - dt * 1.2);  // стекло остывает неохотно
  }

  // встряхивание: активная колба, стик качает — копится тряска, плещется вихрь
  if (s.active === 'flask') {
    const sw = Math.min(1, Math.abs(s.stickX) + Math.abs(s.stickY) * .4);
    s.shake = Math.min(1.5, s.shake + sw * dt * 3.4);
    if (sw < .1) s.shake = Math.max(0, s.shake - dt * 2);
    s.splash = Math.max(s.splash, Math.min(1, s.shake * .75));
    if (s.shake > .25 && s.level > 2)
      for (let i = 0, n = Math.round(s.shake * 60 * dt); i < n; i++) spawnVortex(s);
  } else {
    s.shake = Math.max(0, s.shake - dt * 2);
  }

  // взрыв: стекло не выдержало накала — осколки, вспышка, рестарт по A
  if (s.glassHeat >= EXPLODE_AT && !s.boomed) {
    s.boomed = true;
    s.boomT = 0;
    s.shards = makeShards();
    s.bubbles.length = 0; s.foam.length = 0; s.steam.length = 0;
  }
  if (s.boomed) {
    s.boomT += dt;
    s.active = null;                 // активных режимов после взрыва нет — только рестарт
  }

  stepSteam(s, dt);
  stepRings(s, dt);
  stepVortex(s, dt);
  stepBubbles(s, dt);
}

function drawScene(ctx, rect, s) {
  lastCtx = ctx;
  s.ui = s.ui || {};
  const PAD = Math.max(14, rect.w * 0.055);   // отступ сцены от левого края
  const baseW = rect.w * 0.30;

  const stripH = Math.max(84, Math.min(120, rect.h * 0.17));
  const flaskRect = { x: rect.x + PAD, y: rect.y, w: baseW, h: rect.h - stripH };
  s.ui.flask = { x: flaskRect.x, y: flaskRect.y, w: flaskRect.w, h: flaskRect.h };
  drawFlask2D(ctx, flaskRect, s);
  // «А» в центре колбы; после нажатия исчезает — «вы вошли в режим управления»
  if (s.sel === 'flask' && s.active !== 'flask' && !s.boomed)
    drawAPrompt(ctx, flaskRect.x + flaskRect.w / 2, flaskRect.y + flaskRect.h * .45, 10, s, false);
  drawUnderFlask(ctx, flaskRect, rect, s);
  drawTubes(ctx, { x: rect.x + PAD, y: rect.y, w: rect.w - PAD, h: rect.h }, s);
  drawStream(ctx, s, flaskRect);   // струя наливания — поверх пробирок и колбы
}

/* ============================================================
   ПУЗЫРЬКИ И ПЕНА: частицы живут в svg-координатах полости.
   Спавн у дна, подъём со скоростью от нагрева, гибель у поверхности.
   ============================================================ */
function ySurfSvg(s) {
  const level01 = Math.min(1, s.level / 100);
  return CAV.yBot - (CAV.yBot - CAP.y2) * level01;
}

function stepBubbles(s, dt) {
  if (s.boomed) { s.bubbles.length = 0; s.foam.length = 0; return; }
  const surf = ySurfSvg(s);
  const heat = s.heat;

  // спавн: редкий в холоде, густой на огне, прибавка от встряхивания
  s.spawnAcc += dt * (1.2 + heat * 0.22 + Math.min(1, s.shake) * 6 + s.splash * 3);
  s.spawnAcc = s.level <= 2 ? 0 : Math.min(s.spawnAcc, 5);   // пустая колба пузырей не рожает
  while (s.spawnAcc >= 1 && s.bubbles.length < 90) {
    s.spawnAcc -= 1;
    const y = CAV.yBot - 3 - Math.random() * 10;
    const xl = innerXL(y), xr = innerXR(y);
    if (xr - xl < 10) break;
    s.bubbles.push({
      x: xl + 5 + Math.random() * (xr - xl - 10),
      y,
      r: 1.5 + Math.random() * 2.4 + heat / 100 * 1.6,   // svg-единицы
      vy: 20 + Math.random() * 18 + heat * 0.5,          // svg-единиц/с
      ph: Math.random() * Math.PI * 2,
    });
  }

  const neckOpen = surf < CAV.yCone + 14;   // жидкость дошла до горла
  for (let i = s.bubbles.length - 1; i >= 0; i--) {
    const b = s.bubbles[i];
    b.y -= b.vy * dt;
    if (b.y <= surf + 2) {
      s.rings.push({ x: b.x, y: surf, r: b.r * 1.2, a: .55 });   // колечко на месте лопания
      // у поверхности: в горячей колбе у горлышка часть пузырьков садится пеной
      if (s.splash > .05 && s.foam.length < FOAM_MAX && Math.random() < .85 * s.splash) {
        s.foam.push({ x: b.x, y: Math.max(surf - 2, CAP.y2 + 4), r: b.r + 1.2, ttl: 3 + Math.random() * 3 });
      }
      if (heat > HEAT_STICK && neckOpen && s.foam.length < FOAM_MAX && Math.random() < 0.7) {
        s.foam.push({
          x: b.x,
          y: Math.max(surf - 2, CAP.y2 + 4),
          r: b.r + 1.2,
          ttl: 4 + Math.random() * 4,
        });
      }
      s.bubbles.splice(i, 1);   // «уничтожается наверху» — условие сработало
      continue;
    }
    if (b.y < CAP.y2 - 40) s.bubbles.splice(i, 1); // страховка от утечки
  }

  // пена: чуть подползает вверх, дышит и распадается
  for (let i = s.foam.length - 1; i >= 0; i--) {
    const p = s.foam[i];
    p.ttl -= dt;
    p.y -= dt * 3;
    if (p.ttl <= 0 || p.y < CAP.y2 + 3) { s.foam.splice(i, 1); continue; }
    const pad = 4;
    p.x = Math.max(innerXL(p.y) + pad, Math.min(innerXR(p.y) - pad, p.x));
  }
}

// трещина накала: ломаная от стенки внутрь полости, случайная при каждом прогоне
function makeCrack() {
  const side = Math.random() < .5 ? 'l' : 'r';
  const y0 = CAV.yCone + 30 + Math.random() * (CAV.yBot - CAV.yCone - 50);
  const pts = [];
  let x = side === 'l' ? innerXL(y0) + 2 : innerXR(y0) - 2;
  let y = y0;
  const dir = side === 'l' ? 1 : -1;
  pts.push([x, y]);
  for (let i = 0, n = 3 + (Math.random() * 2 | 0); i < n; i++) {
    x += dir * (6 + Math.random() * 9);
    y += (Math.random() - .5) * 14;
    y = Math.max(CAV.yCone + 15, Math.min(CAV.yBot - 8, y));
    pts.push([x, y]);
  }
  return pts;
}

/* ============================================================
   ВАУ-ПАКЕТ: рестарт, взрыв, пар, колечки лопания, вихрь
   ============================================================ */
// рестарт после взрыва: чистая колба, полные пробирки
function restartFlask(s) {
  s.level = 0;
  s.color = [70, 100, 130];
  s.glassHeat = 0;
  s.cracks.length = 0;
  s.boomed = false; s.boomT = 0; s.shards = null;
  s.splash = 0; s.shake = 0;
  s.bubbles.length = 0; s.foam.length = 0;
  s.steam.length = 0; s.rings.length = 0; s.vortex.length = 0;
  for (const tb of s.tubes) tb.lvl = 60;
  s.active = null; s.sel = 'burner';
}

// осколки взрыва: разлетающиеся искры-линии из центра колбы
function makeShards() {
  const shards = [];
  for (let i = 0; i < 14; i++) {
    shards.push({
      ang: (i / 14) * TAU + (Math.random() - .5) * .4,
      spd: 90 + Math.random() * 90,
      len: 8 + Math.random() * 16,
    });
  }
  return { cx: 118, cy: (CAP.y2 + CAV.yBot) / 2, shards };
}

function drawBoom(ctx, r, f, s) {
  const t = s.boomT;
  const flash = Math.max(0, 1 - t * 2.2);          // вспышка затухает за полсекунды
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,240,210,${(flash * .55).toFixed(3)})`;
    ctx.fillRect(r.x - 12, r.y - 12, r.w + 24, r.h + 24);
  }
  if (s.shards) {
    ctx.strokeStyle = `rgba(255,${Math.round(200 - 80 * clamp01(t))},80,${Math.max(0, .9 - t * .9).toFixed(2)})`;
    ctx.lineWidth = 1.6;
    for (const sh of s.shards.shards) {
      const d = t * sh.spd;
      ctx.beginPath();
      ctx.moveTo(XS(s.shards.cx + Math.cos(sh.ang) * d, f), YS(s.shards.cy + Math.sin(sh.ang) * d, f));
      ctx.lineTo(XS(s.shards.cx + Math.cos(sh.ang) * (d + sh.len), f), YS(s.shards.cy + Math.sin(sh.ang) * (d + sh.len), f));
      ctx.stroke();
    }
  }
  const a = .6 + .4 * Math.sin(s.t * 5);
  ctx.fillStyle = `rgba(255,120,70,${a.toFixed(2)})`;
  ctx.font = `bold ${Math.round(r.w * .16)}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('BOOM', r.x + r.w / 2, r.y + r.h * .45);
  ctx.fillStyle = `rgba(${LIME},${(.5 + .4 * Math.sin(s.t * 3)).toFixed(2)})`;
  ctx.font = `${Math.max(9, Math.round(r.w * .06))}px monospace`;
  ctx.fillText('A — заново', r.x + r.w / 2, r.y + r.h * .56);
  ctx.textAlign = 'left';
}

// завихрение: частицы кружат по эллипсу в толще жидкости, радиус растёт — вихрь рассеивается
function spawnVortex(s) {
  s.vortex.push({
    ang: Math.random() * TAU,
    rad: 10 + Math.random() * 45,
    cy: CAV.yCone + 40 + Math.random() * (CAV.yBot - CAV.yCone - 60),
    av: 3.5 + Math.random() * 4,          // угловая скорость, рад/с
    ttl: .8 + Math.random() * 1.2,
    r: 1.2 + Math.random() * 1.6,
  });
}

function stepVortex(s, dt) {
  for (let i = s.vortex.length - 1; i >= 0; i--) {
    const v = s.vortex[i];
    v.ttl -= dt;
    v.ang += v.av * dt;
    v.rad += dt * 6;
    if (v.ttl <= 0) s.vortex.splice(i, 1);
  }
}

function drawVortex(ctx, f, s) {
  for (const v of s.vortex) {
    const x = 118 + Math.cos(v.ang) * v.rad;
    const y = v.cy + Math.sin(v.ang) * v.rad * .45;
    const a = clamp01(v.ttl) * .5;
    ctx.beginPath();
    ctx.arc(XS(x, f), YS(y, f), v.r * f.s, 0, TAU);
    ctx.fillStyle = css(mix(s.color, [255, 255, 255], .45), a.toFixed(2));
    ctx.fill();
  }
}

// колечки от лопнувших пузырьков
function stepRings(s, dt) {
  for (let i = s.rings.length - 1; i >= 0; i--) {
    const g = s.rings[i];
    g.r += dt * 20;
    g.a -= dt * 1.5;
    if (g.a <= 0) s.rings.splice(i, 1);
  }
}

function drawRings(ctx, f, s) {
  for (const g of s.rings) {
    ctx.beginPath();
    ctx.ellipse(XS(g.x, f), YS(g.y, f), g.r * f.s, Math.max(.5, g.r * f.s * .35), 0, 0, TAU);
    ctx.strokeStyle = css(mix(s.color, [255, 255, 255], .5), clamp01(g.a).toFixed(2));
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

// пар над кипящей колбой: клубы поднимаются от поверхности, расширяются, тают
function stepSteam(s, dt) {
  if (s.boomed) { s.steam.length = 0; return; }
  const surf = ySurfSvg(s);
  if (s.heat > 75 && s.level > 3 && s.steam.length < 16 && Math.random() < STEAM_RATE * dt) {
    const xl = innerXL(surf), xr = innerXR(surf);
    s.steam.push({
      x: (xl + xr) / 2 + (Math.random() - .5) * (xr - xl) * .6,
      y: surf - 4,
      r: 3 + Math.random() * 4,
      vy: 14 + Math.random() * 10,
      ttl: 1.6 + Math.random() * 1.4,
      ph: Math.random() * TAU,
    });
  }
  for (let i = s.steam.length - 1; i >= 0; i--) {
    const p = s.steam[i];
    p.ttl -= dt;
    p.y -= p.vy * dt;
    p.r += dt * 4;
    p.x += Math.sin(s.t * 2 + p.ph) * 3 * dt;
    if (p.ttl <= 0) s.steam.splice(i, 1);
  }
}

function drawSteam(ctx, f, s) {
  for (const p of s.steam) {
    const a = clamp01(p.ttl / 1.6) * .16;
    ctx.beginPath();
    ctx.arc(XS(p.x, f), YS(p.y, f), p.r * f.s, 0, TAU);
    ctx.fillStyle = `rgba(225,240,235,${a.toFixed(3)})`;
    ctx.fill();
  }
}

/* ============================================================
   ОГОНЬКИ: каплевидные синие (как на газу)
   В нуле их нет; все три видны сразу от первого процента нагрева
   и растут вместе с ним (калибровка пользователя сохранена).
   ============================================================ */
function drawFlames(ctx, f, s) {
  const h = s.heat;
  if (h < 1) return;
  const xC = XS(118, f), yB = YS(FLOOR.y + 35, f);
  const flames = [
    { dx: -18, k: .7, ph: 0 },
    { dx: 0,   k: 1,  ph: 2.1 },
    { dx: 18,  k: .7, ph: 4.2 },
  ];
  for (const fl of flames) {
    if (fl.k <= 0) continue;
    const H_ = (6 + h / 100 * 20) * fl.k * f.s * (1 + Math.sin(s.t * 9 + fl.ph) * .08);
    const W_ = H_ * .5;
    const fx = xC + fl.dx * f.s, fy = yB;
    // свечение
    const g = ctx.createRadialGradient(fx, fy - H_ * .4, 1, fx, fy - H_ * .4, W_ * 2.4);
    g.addColorStop(0, `rgba(${BLUE},.35)`);
    g.addColorStop(1, `rgba(${BLUE},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(fx, fy - H_ * .4, W_ * 2.4, 0, TAU); ctx.fill();
    // капля: остриё вверх
    ctx.beginPath();
    ctx.moveTo(fx, fy - H_);
    ctx.bezierCurveTo(fx + W_ * .75, fy - H_ * .45, fx + W_ * .8, fy - H_ * .12, fx, fy);
    ctx.bezierCurveTo(fx - W_ * .8, fy - H_ * .12, fx - W_ * .75, fy - H_ * .45, fx, fy - H_);
    ctx.closePath();
    ctx.fillStyle = `rgba(${BLUE},.55)`;
    ctx.fill();
    // голубое ядро
    ctx.beginPath();
    ctx.ellipse(fx, fy - H_ * .28, W_ * .38, H_ * .34, 0, 0, TAU);
    ctx.fillStyle = 'rgba(200,235,255,.8)';
    ctx.fill();
  }
}


/* ============================================================
   ПОД КОЛБОЙ: конфорка, огоньки, контроллер (стик + A)
   ============================================================ */
// струя наливания: пунктир от носика активной пробирки к горлу колбы
function drawStream(ctx, s, fr) {
  if (!s.active || !s.active.startsWith('tube')) return;
  const tb = s.tubes[+s.active.slice(4)];
  if (!tb || !tb.hit || tb.lvl <= 0 || s.level >= 100) return;
  const f = fit(fr);
  const x1 = tb.hit.x + tb.hit.w / 2;
  const y1 = tb.hit.y + tb.hit.h - 4;
  const x2 = XS(118, f), y2 = YS(CAP.y2, f) + 2;
  ctx.save();
  ctx.strokeStyle = css(tb.col, .75);
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.lineDashOffset = -s.t * 30;      // пунктир течёт — струя живая
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.bezierCurveTo(x1, (y1 + y2) / 2, x2 + (x1 - x2) * .3, y2 - 20, x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawUnderFlask(ctx, fr, arena, s) {
  const f = fit(fr);

  // каплевидные синие огоньки — сразу под дном колбы
  drawFlames(ctx, f, s);

  // контроллер: стик, иконки, ручка (при активной конфорке), кнопка A
  drawControls(ctx, arena, s, f);
}


function drawKnob(ctx, x, y, R, s) {
  // зубчатая решётка
  ctx.strokeStyle = `rgba(${LIME},.55)`; ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * R * 1.02, y + Math.sin(a) * R * 1.02);
    ctx.lineTo(x + Math.cos(a) * R * 1.16, y + Math.sin(a) * R * 1.16);
    ctx.stroke();
  }
  // дуга уровня
  const a0 = -Math.PI / 2, a1 = (s.knob.disp ?? s.knob.angle) * Math.PI / 180;
  ctx.beginPath(); ctx.arc(x, y, R * 1.3, a0, Math.max(a0 + .01, a1));
  ctx.strokeStyle = 'rgba(255,150,40,.8)'; ctx.lineWidth = 3; ctx.stroke();
  // корпус и указатель
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU);
  ctx.fillStyle = 'rgba(20,26,20,.95)'; ctx.fill();
  ctx.strokeStyle = `rgba(${LIME},.8)`; ctx.lineWidth = 2; ctx.stroke();
  const pa = ((s.knob.disp ?? s.knob.angle) - 90) * Math.PI / 180 + Math.PI / 2;
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(pa) * R * .25, y + Math.sin(pa) * R * .25);
  ctx.lineTo(x + Math.cos(pa) * R * .85, y + Math.sin(pa) * R * .85);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
}


/* ---------- контроллер из flask_v9: стик, иконки, ручка, кнопка A ---------- */
function drawControls(ctx, c, s, f) {
  // ---- ручка конфорки: под колбой, ниже огоньков ----
  const kR = clamp(c.h * .11, 20, 34);
  const kx = XS(118, f);                        // центр колбы
  const yB = YS(FLOOR.y + 35, f);               // база огоньков — ручка ниже них
  const ky = clamp(yB + kR * 1.85, c.y + kR + 4, c.y + c.h - kR - 6);
  s.ui.knob = { cx: kx, cy: ky, r: kR };
  drawKnob(ctx, kx, ky, kR, s);
  // «А» в центре крутилки; после нажатия исчезает — «вы вошли в режим управления»
  if (s.sel === 'burner' && s.active !== 'burner' && !s.boomed)
    drawAPrompt(ctx, kx, ky, Math.round(kR * .45), s, false);
}

/* ---------- приглашение «A» над выбранной целью ---------- */
function drawAPrompt(ctx, x, y, r, s, on) {
  const a = on ? 1 : .55 + .35 * Math.sin(s.t * 4);   // активная горит ровно, выбранная пульсирует
  if (on) {
    const g = ctx.createRadialGradient(x, y, 1, x, y, r * 2);
    g.addColorStop(0, `rgba(${LIME},.25)`); g.addColorStop(1, `rgba(${LIME},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r * 2, 0, TAU); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.strokeStyle = `rgba(${LIME},${a})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = `rgba(255,255,255,${a})`;
  ctx.font = `bold ${Math.round(r)}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('A', x, y + 1);
  ctx.textBaseline = 'alphabetic';
}

function drawIconBurner(ctx, x, y, r, s) {
  const sel = s.sel === 'burner', on = s.active === 'burner';
  const a = ((s.knob.disp ?? s.knob.angle) - 90) * Math.PI / 180 + Math.PI / 2;
  if (on) {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r * 2);
    g.addColorStop(0, `rgba(${LIME},.25)`); g.addColorStop(1, `rgba(${LIME},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r * 2, 0, TAU); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.strokeStyle = on ? `rgba(${LIME},1)` : sel ? `rgba(${LIME},.8)` : `rgba(${LIME},.35)`;
  ctx.lineWidth = sel || on ? 2 : 1.4; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * .45, 0, TAU);
  ctx.fillStyle = `rgba(${LIME},${on ? .8 : .3})`; ctx.fill();
  // указатель ручки
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(a) * r * .5, y + Math.sin(a) * r * .5);
  ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  ctx.strokeStyle = `rgba(${LIME},${on ? 1 : .6})`; ctx.lineWidth = 2; ctx.stroke();
}

function drawIconPour(ctx, x, y, r, s) {
  const sel = s.sel === 'pour', on = s.active === 'pour';
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.bezierCurveTo(x + r * .8, y - r * .1, x + r * .62, y + r * .8, x, y + r);
  ctx.bezierCurveTo(x - r * .62, y + r * .8, x - r * .8, y - r * .1, x, y - r);
  ctx.closePath();
  ctx.strokeStyle = on ? `rgba(${LIME},1)` : sel ? `rgba(${LIME},.8)` : `rgba(${LIME},.35)`;
  ctx.lineWidth = sel || on ? 2 : 1.4; ctx.stroke();
  if (on) {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r * 2);
    g.addColorStop(0, `rgba(${LIME},.2)`); g.addColorStop(1, `rgba(${LIME},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r * 2, 0, TAU); ctx.fill();
  }
}

/* ---------- пробирки RGB-реагентов справа (из flask_v10) ---------- */
function drawTubes(ctx, rect, s) {
  const areaX = rect.x + rect.w * 0.42;
  const areaW = rect.w * 0.40;
  const areaH = rect.h * 0.40;
  const cyA = rect.y + rect.h * 0.42;

  const SC = 0.7;                               // масштаб пробирок (был 1.0)
  const tw = Math.min(areaW / 3.8, areaH * 0.22) * SC;
  const th = areaH * SC;
  const gap = (areaW - tw * 3) / 4;

  for (let i = 0; i < 3; i++) {
    const t = s.tubes[i];
    const x = areaX + gap + i * (tw + gap);
    const y = cyA - th / 2;
    t.hit = { x: x - tw * 0.5, y, w: tw * 2, h: th };

    const r = tw / 2;

    // полость пробирки: ровный контур без стыков — им же клипуем жидкость
    const bodyPath = (p) => {
      p.beginPath();
      p.moveTo(x, y);
      p.lineTo(x, y + th - r);
      p.arc(x + tw / 2, y + th - r, r, Math.PI, 0, true);
      p.lineTo(x + tw, y);
      p.closePath();
    };

    ctx.save();

    // ---- жидкость: клип по полости, заливка с запасом — до самых стенок ----
    const empty = t.lvl <= 0.5;                   // пустая пробирка: жидкости и плёнки нет
    const lvl = empty ? 0 : clamp(t.lvl / 100, 0.05, 1);
    const liqTop = y + (th - r) * (1 - lvl) + r * 0.4;
    const liqBot = y + th;
    ctx.save();
    bodyPath(ctx);
    ctx.clip();
    if (!empty) {
    const g = ctx.createLinearGradient(0, liqTop, 0, liqBot);
    g.addColorStop(0, css(t.col, 0.95));
    g.addColorStop(1, css(t.col, 0.55));
    ctx.fillStyle = g;
    ctx.fillRect(x - 4, liqTop, tw + 8, liqBot - liqTop + 4);

    // поверхность дышит — лёгкая светлая линия по уровню
    ctx.beginPath();
    for (let px = 0; px <= tw; px += 4) {
      const py = liqTop + Math.sin(s.t * 2 + i * 2.1 + px * 0.12) * 1.2;
      px ? ctx.lineTo(x + px, py) : ctx.moveTo(x, py);
    }
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    }   // end if (!empty)

    // блик стекла — вертикальная полоска света на всю высоту
    ctx.beginPath();
    ctx.moveTo(x + tw * .24, y + 5);
    ctx.lineTo(x + tw * .24, y + th - r * .7);
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    ctx.lineWidth = Math.max(2, tw * .14);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.restore();

    // ---- корпус поверх жидкости: неоновый контур остаётся целым ----
    const sel = s.sel === `tube${i}`;
    const on = s.active === `tube${i}`;
    bodyPath(ctx);
    ctx.strokeStyle = css(WALL, on ? 1 : sel ? .9 : .55);
    ctx.lineWidth = on || sel ? 2.6 : 2.2;
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(198,255,51,.55)';
    ctx.shadowBlur = on ? 14 : sel ? 10 : 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // приглашение «A» над выбранной пробиркой
    if (sel && !on && !s.boomed) drawAPrompt(ctx, x + tw / 2, y - 14, 10, s, false);

    // горловина-ободок
    ctx.strokeStyle = css(WALL, 0.95);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x - 2, y); ctx.lineTo(x + tw + 2, y);
    ctx.stroke();
    ctx.restore();
  }
}

/* ============================================================
   ГЕОМЕТРИЯ — точный перенос из chemicalBottle.svg (236×321)
   ============================================================ */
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
  yCone: NECK.yCone + WALL_T * (Math.sqrt(1 + SLOPE * SLOPE) - 1) / SLOPE, // ~96.6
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
  ctx.lineTo(XS(CAV.xl, f), YS(CAV.yCone, f));                    // горло вниз до плеча
  // левый нижний угол + дно (arcTo сам доводит линию до касательной)
  ctx.arcTo(XS(CAV.vLx, f), YS(CAV.yBot, f), XS(CAV.xr, f), YS(CAV.yBot, f), R * f.s);
  // правый нижний угол + конус вверх до плеча
  ctx.arcTo(XS(CAV.vRx, f), YS(CAV.yBot, f), XS(CAV.xr, f), YS(CAV.yBot, f), R * f.s);
  ctx.lineTo(XS(CAV.xr, f), YS(CAV.yCone, f));                    // конус вверх до плеча
  ctx.lineTo(XS(CAV.xr, f), YS(CAP.y2, f));                       // горло вверх
  if (closeTop) ctx.closePath();
}

// ===== 2D-рендер колбы в арене =====
function drawFlask2D(ctx, r, s) {
  const f = fit(r);
  const k = f.s;
  const t = s.t;
  const cx = XS(118, f);
  const botIn = YS(CAV.yBot, f);
  const topLiq = YS(CAP.y2, f);
  const gHeat = clamp01(s.glassHeat / 100);   // накал стекла 0..1 — красит контур в тёплое

  // после взрыва: вместо колбы — осколки, вспышка и надпись рестарта
  if (s.boomed) { drawBoom(ctx, r, f, s); return; }

  // подсветка выбранной/активной колбы — мягкое свечение за стеклом
  const flGlow = s.active === 'flask' ? .20 : s.sel === 'flask' ? .10 : 0;
  if (flGlow) {
    const gx = r.x + r.w / 2, gy = r.y + r.h * .55;
    const g = ctx.createRadialGradient(gx, gy, 8, gx, gy, r.w * .75);
    g.addColorStop(0, `rgba(${LIME},${flGlow})`);
    g.addColorStop(1, `rgba(${LIME},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(r.x - 24, r.y - 24, r.w + 48, r.h + 48);
  }

  const boomShake = s.boomed ? Math.max(0, 1 - s.boomT * 2.5) * 7 : 0;
  const wob = boomShake * Math.sin(s.t * 55) + s.shake * Math.sin(s.t * 40) * 3;

  ctx.save();
  ctx.translate(wob, 0);

  // ===== СЛОЙ 1: стекло — заливка между внешним и внутренним контуром =====
  flaskPath(ctx, f);
  cavityPath(ctx, f, true, true);        // второй подпуть того же пути для evenodd
  ctx.fillStyle = css(WALL, .07);
  ctx.fill('evenodd');

  // ===== СЛОЙ 1: неоновый внешний штрих =====
  flaskPath(ctx, f);
  ctx.strokeStyle = css(mix(WALL, [255, 90, 60], gHeat));
  ctx.lineWidth = Math.max(1.5, 3 * k);
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(198,255,51,.8)';
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // ===== СЛОЙ 2: внутренняя стенка =====
  cavityPath(ctx, f, false);
  ctx.strokeStyle = css(WALL, .35);
  ctx.lineWidth = Math.max(1, 1.5 * k);
  ctx.stroke();

  // трещины накала: тёплые ломаные, ярче и горячее по мере накала
  if (s.cracks.length) {
    ctx.strokeStyle = `rgba(255,${Math.round(120 + 60 * gHeat)},60,${(.25 + .55 * gHeat).toFixed(2)})`;
    ctx.lineWidth = Math.max(1, 1.2 * k);
    ctx.shadowColor = 'rgba(255,110,60,.6)';
    ctx.shadowBlur = 6 * gHeat;
    for (const c of s.cracks) {
      ctx.beginPath();
      c.forEach(([px, py], i) => i ? ctx.lineTo(XS(px, f), YS(py, f)) : ctx.moveTo(XS(px, f), YS(py, f)));
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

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
  const heat01 = clamp01(s.heat / 100);
  // амплитуда от фактического нагрева: холодная колба — зеркало, кипение — буря
  const amp = 0.5 + Math.pow(heat01, 1.5) * 4.5 + s.splash * 2.2;
  const surf = botIn - (botIn - topLiq) * level01;

  ctx.save();
  cavityPath(ctx, f, true);
  ctx.clip();

  // тело жидкости
  ctx.beginPath();
  const xlS = XS(innerXL(CAV.yBot), f);
  const xrS = XS(innerXR(CAV.yBot), f);
  // медленный боб уровня тоже от нагрева (s.wPhase копится в stepScene)
  ctx.moveTo(xlS, surf + Math.sin(s.wPhase * .6) * amp);
  for (let px = 0; px <= r.w; px += 6)
    ctx.lineTo(r.x + px,
      surf
      + Math.sin(px * 0.09 + s.wPhase) * amp                          // основная волна
      + Math.sin(px * 0.23 - s.wPhase * 1.7) * amp * .4 * heat01);    // мелкая рябь кипения
  ctx.lineTo(xrS, botIn);
  ctx.lineTo(xlS, botIn);
  ctx.closePath();
  ctx.fillStyle = css(s.color, .55);
  ctx.fill();

  // осадок: светящийся слой у дна, на огне разгорается ярче (в пустой колбе его нет)
  if (s.level > 0.5) {
    const sg = ctx.createLinearGradient(0, botIn - r.h * .18, 0, botIn);
    sg.addColorStop(0, 'rgba(198,255,51,0)');
    sg.addColorStop(1, css(WALL, .35 + .3 * heat01));
    ctx.fillStyle = sg;
    ctx.fillRect(r.x, botIn - r.h * .18, r.w, r.h * .18);
  }

  // ===== пузырьки: частицы из s.bubbles (svg-координаты), окрашены в цвет жидкости =====
  for (const b of s.bubbles) {
    const bx = XS(b.x + Math.sin(t * 2.2 + b.ph) * 2.5, f);
    const by = YS(b.y, f);
    const br = b.r * f.s;
    // таяние у поверхности: чем ближе к ней — тем прозрачнее
    const a = clamp01((b.y - ySurfSvg(s)) / 14) * .85;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.strokeStyle = css(mix(s.color, [255, 255, 255], .6), (a * .9).toFixed(2));
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = css(mix(s.color, [255, 255, 255], .85), (a * .4).toFixed(2));
    ctx.fill();
  }

  // ===== пена у горлышка: осевшие пузырьки, тонированы цветом жидкости =====
  for (const p of s.foam) {
    const bx = XS(p.x, f);
    const by = YS(p.y + Math.sin(t * 3 + p.x) * 1.2, f);
    const br = p.r * f.s;
    const a = clamp01(p.ttl / 1.5) * .8;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = css(mix(s.color, [255, 255, 255], .78), (a * .85).toFixed(3));
    ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${(a * .5).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  drawRings(ctx, f, s);      // колечки на местах лопания
  drawVortex(ctx, f, s);     // завихрение при встряхивании

  ctx.restore();
  drawSteam(ctx, f, s);      // пар над колбой — поверх стекла
  ctx.restore();
}

/* ============================================================
   ЭКСПОРТ ДЛЯ ВИТРИНЫ (main.js)
   ============================================================ */
export const flask = {
  id: 'flask',
  title: 'колба',
  armedHint: 'Крестовина/стик — выбор цели · A — активировать · конфорка: стик вверх/вниз · пробирка льёт · колба: стик — встряхнуть',
  deadline: Infinity,   // песочница: общий автопровал витрины отключён

  spawn(now) {
    const s = makeState(now);
    setLive(s);
    return s;
  },
  step(s, dt) { stepScene(s, dt); },
  draw(ctx, rect, s) { drawScene(ctx, rect, s); },
  // витрина вызывает press(trial, now) без координат — клики сцена
  // разбирает сама через шину (pointer:down выше)
  press(s, now) { s.now = now; },
  release() { return null; },
};

// Оверлей больше не нужен (2D-версия). Пустышка оставлена, чтобы main.js не падал:
// можно удалить импорт и вызов hideFlaskOverlay() из main.js.
export function hideFlaskOverlay() {}

// ===== значок бутылки для витрины (main.js) =====
// Та же геометрия, что и в арене: внешний контур, полость, уровень жидкости.
export function drawBottleIcon(ctx, x, y, size, level = 30) {
  const h = size * VH / VW;
  const f = fit({ x, y, w: size, h });
  const k = f.s;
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
  ctx.fillStyle = css([70, 200, 29], .55);
  ctx.beginPath();
  ctx.moveTo(XS(innerXL(CAV.yBot), f), surf);
  ctx.lineTo(XS(innerXR(CAV.yBot), f), surf);
  ctx.lineTo(XS(innerXR(CAV.yBot), f), botIn);
  ctx.lineTo(XS(innerXL(CAV.yBot), f), botIn);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
