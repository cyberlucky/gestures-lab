// src/input-pointer.js — третий источник: мышь и тач.
// Не эмитит кнопочные события: у указателя другой язык — координаты.
import { events } from './event-system.js';

export function startPointer(canvas) {
  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) / r.width,  // 0..1 — доля от ширины
      y: (e.clientY - r.top) / r.height,  // 0..1 — доля от высоты
    };
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    events.emit('pointer:down', { ...toCanvas(e), id: e.pointerId });
  });
  canvas.addEventListener('pointermove', (e) => {
    events.emit('pointer:move', { ...toCanvas(e), id: e.pointerId });
  });
  canvas.addEventListener('pointerup', (e) => {
    events.emit('pointer:up', { ...toCanvas(e), id: e.pointerId });
  });
}