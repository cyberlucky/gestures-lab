// Шина событий: publish/subscribe. Издатели не знают подписчиков,
// подписчики не знают друг о друге.

export class EventSystem {
  #listeners = new Map();

  // Подписка. Возвращает функцию отписки — удобно хранить и вызывать позже.
  on(event, handler) {
    if (!this.#listeners.has(event)) this.#listeners.set(event, []);
    this.#listeners.get(event).push(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const list = this.#listeners.get(event);
    if (!list) return;
    const i = list.indexOf(handler);
    if (i !== -1) list.splice(i, 1);
  }

  // Выброс события. Копия списка нужна, чтобы отписка внутри
  // обработчика не ломала обход (классическая ловушка шин событий).
  emit(event, payload) {
    const list = this.#listeners.get(event);
    if (!list) return;
    for (const handler of [...list]) handler(payload);
  }
}

// Единственный экземпляр на всё приложение
export const events = new EventSystem();
