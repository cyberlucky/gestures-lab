// Жестовый слой: интерпретация нажатий во времени.
// Слушает raw-события input.js, выбрасывает смысловые.
import { events } from './event-system.js';

export const HOLD_MS = 500; // порог: меньше — tap, дольше — hold

const held = new Map(); // index -> время нажатия

events.on('button:pressed', ({ index }) => {
  held.set(index, performance.now());
});

events.on('button:released', ({ index, name }) => {
  const start = held.get(index);
  held.delete(index);
  if (start === undefined) return;

  const heldMs = performance.now() - start;
  if (heldMs < HOLD_MS) {
    events.emit('gesture:tap', { index, name });
  } else {
    events.emit('gesture:hold', { index, name, durationMs: heldMs });
  }
});

// Пока кнопка держится — выбрасываем прогресс 0..1 для радиальной шкалы
setInterval(() => {
  const now = performance.now();
  for (const [index, start] of held) {
    const t = Math.min(1, (now - start) / HOLD_MS);
    events.emit('gesture:hold-progress', { index, t });
  }
}, 16);
