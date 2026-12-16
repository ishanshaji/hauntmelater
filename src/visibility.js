export const CARD_OBSERVER_ROOT_MARGIN = '100px 0px';

export const ANIMATED_CARD_SELECTOR =
  '.card, .board-card:not(.is-banished), .pg-ghost:not(.is-banished):not(.is-gone)';

/**
 * Tracks viewport visibility of animated cards and ghost blocks using a single
 * IntersectionObserver, toggling `data-offscreen="1"` so CSS can pause off-screen
 * portrait animations without touching on-screen motion or gentleMode overrides.
 * Falls back to a safe no-op when IntersectionObserver is unavailable.
 */
export function createCardVisibilityObserver({
  Observer = typeof globalThis.IntersectionObserver === 'function' ? globalThis.IntersectionObserver : null,
  rootMargin = CARD_OBSERVER_ROOT_MARGIN,
  selector = ANIMATED_CARD_SELECTOR,
} = {}) {
  if (typeof Observer !== 'function') {
    return {
      observe() {},
      disconnect() {},
    };
  }

  const observer = new Observer(
    (entries) => {
      for (const entry of entries) {
        const target = entry?.target;
        if (!target) continue;
        if (entry.isIntersecting) {
          target.removeAttribute('data-offscreen');
        } else {
          target.setAttribute('data-offscreen', '1');
        }
      }
    },
    { rootMargin },
  );

  return {
    observe(root) {
      observer.disconnect();
      if (!root || typeof root.querySelectorAll !== 'function') return;
      const targets = root.querySelectorAll(selector);
      for (const el of targets) {
        observer.observe(el);
      }
    },
    disconnect() {
      observer.disconnect();
    },
  };
}
