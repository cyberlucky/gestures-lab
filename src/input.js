// Слой ввода: опрос геймпада, отслеживание переходов, выброс событий.
import { events } from './event-system.js';

export const DEADZONE = 0.12;

export const STANDARD_BUTTONS = [
  'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT',
  'Select', 'Start', 'L3', 'R3',
  'Up', 'Down', 'Left', 'Right', 'Guide',
];

const POLL_MS = 16;
const STICK_SPEED = 0.15;

let connected = false;
let prev = null; // { buttons, sticks: [{x,y}, {x,y}] }

const keys = { up: false, down: false, left: false, right: false, fire: false, back: false };
let vx = 0, vy = 0;

const KEYMAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  Space: 'fire', Escape: 'back',
};

window.addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (!k) return;
  e.preventDefault();
  keys[k] = true;
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (!k) return;
  e.preventDefault();
  keys[k] = false;
});

// Радиальная мёртвая зона с линейным пересчётом за границей
function applyDeadzone(x, y) {
  const mag = Math.hypot(x, y);
  if (mag <= DEADZONE) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - DEADZONE) / (1 - DEADZONE)); // <-- clamp
  return { x: (x / mag) * scaled, y: (y / mag) * scaled };
}

// События для каждого стика отдельно, с идентификатором источника
function emitSticks(sticks) {
  sticks.forEach((s, i) => {
    const p = prev ? prev.sticks[i] : null;
    if (!p || Math.abs(s.x - p.x) > 0.001 || Math.abs(s.y - p.y) > 0.001) {
      events.emit('stick:moved', { stick: i, x: s.x, y: s.y });
    }
  });
}

function handleSnapshot(buttons, axes) {
  const names = (i) => STANDARD_BUTTONS[i] ?? `#${i}`;
  // кнопка может прийти объектом (пад) или булеаном (клавиатура)
  const pressedOf = (b) => (typeof b === 'object' ? !!b.pressed : !!b);
  const valueOf = (b) => (typeof b === 'object' ? (b.value ?? (b.pressed ? 1 : 0)) : (b ? 1 : 0));

  if (prev) {
    buttons.forEach((b, i) => {
      const p = pressedOf(b), pp = prev.buttons[i];
      if (p && !pp) events.emit('button:pressed', { index: i, name: names(i) });
      if (!p && pp) events.emit('button:released', { index: i, name: names(i) });
    });
  }

  // аналоговые триггеры: LT (6) и RT (7)
  const trig = [valueOf(buttons[6]), valueOf(buttons[7])];
  if (!prev || Math.abs(trig[0] - prev.triggers[0]) > 0.02) {
    events.emit('trigger:moved', { index: 6, name: 'LT', value: trig[0] });
  }
  if (!prev || Math.abs(trig[1] - prev.triggers[1]) > 0.02) {
    events.emit('trigger:moved', { index: 7, name: 'RT', value: trig[1] });
  }

  emitSticks([
    applyDeadzone(axes[0] ?? 0, axes[1] ?? 0),
    applyDeadzone(axes[2] ?? 0, axes[3] ?? 0),
  ]);

  prev = {
    buttons: buttons.map(pressedOf),
    sticks: [
      applyDeadzone(axes[0] ?? 0, axes[1] ?? 0),
      applyDeadzone(axes[2] ?? 0, axes[3] ?? 0),
    ],
    triggers: trig,
  };
}


function handleKeyboard() {
  const tx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const ty = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  vx += Math.sign(tx - vx) * Math.min(STICK_SPEED, Math.abs(tx - vx));
  vy += Math.sign(ty - vy) * Math.min(STICK_SPEED, Math.abs(ty - vy));

  // нормализация: диагональ не должна превышать единичный круг
  const mag = Math.hypot(vx, vy);
  if (mag > 1) { vx /= mag; vy /= mag; }

  const buttons = new Array(STANDARD_BUTTONS.length).fill(false);
  buttons[0] = keys.fire;
  buttons[1] = keys.back;   // Escape эмулирует B
  handleSnapshot(buttons, [vx, vy, 0, 0]);
}

function poll() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const pad = Array.from(pads).find((p) => p && p.connected);

  if (pad) {
    if (!connected) {
      connected = true;
      events.emit('pad:connected', { id: pad.id, mapping: pad.mapping });
    }
    handleSnapshot(pad.buttons, pad.axes);
  } else {
    if (connected) {
      connected = false;
      prev = null;
      events.emit('pad:disconnected', {});
    }
    handleKeyboard();
  }
}

export function startInput() {
  setInterval(poll, POLL_MS);
}
