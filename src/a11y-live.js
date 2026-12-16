// Shared persistent dual-channel live-region announcer (WCAG 2.2 SC 4.1.3, ARIA22, ARIA19).
// Mounted on document.body outside #app so announcements survive full #main-content renders.

/**
 * Creates a persistent polite (`role="status"`) and assertive (`role="alert"`) live-region pair
 * on `doc.body`, with per-channel timer cancellation to prevent stale queued announcements.
 *
 * @param {Document} [doc]
 * @param {object} [options]
 * @param {number} [options.delayMs=50]
 * @param {typeof setTimeout} [options.setTimer=setTimeout]
 * @param {typeof clearTimeout} [options.clearTimer=clearTimeout]
 */
export function createLiveAnnouncer(
  doc = document,
  { delayMs = 50, setTimer = setTimeout, clearTimer = clearTimeout } = {},
) {
  function mountRegion(role, live) {
    const el = doc.createElement('p');
    el.className = 'sr-only';
    el.setAttribute('role', role);
    el.setAttribute('aria-live', live);
    el.setAttribute('aria-atomic', 'true');
    doc.body.append(el);
    return el;
  }

  const regions = {
    polite: mountRegion('status', 'polite'),
    assertive: mountRegion('alert', 'assertive'),
  };
  const timers = { polite: 0, assertive: 0 };

  function clear(channel = 'polite') {
    const key = channel === 'assertive' ? 'assertive' : 'polite';
    if (timers[key]) {
      clearTimer(timers[key]);
      timers[key] = 0;
    }
    regions[key].textContent = '';
  }

  function announce(text, politeness = 'polite') {
    const key = politeness === 'assertive' ? 'assertive' : 'polite';
    const message = text == null ? '' : String(text).trim();
    clear(key);
    if (!message) return;
    timers[key] = setTimer(() => {
      timers[key] = 0;
      regions[key].textContent = message;
    }, delayMs);
  }

  return {
    polite: regions.polite,
    assertive: regions.assertive,
    announce,
    clear,
  };
}
