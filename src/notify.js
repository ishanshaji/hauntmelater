// System_Notification effects (Requirement 17.9).
// Shows a notification when a reminder becomes Furious (stage 2) or Overdue (stage 3),
// and reports clicks back to the app so it can open that reminder.
import { SPOOKY_LINES } from './logic.js';

const ICON = '/icon.svg';
export const OPEN_MESSAGE = 'hml-open-reminder';
export const OPEN_PARAM = 'open';

const granted = () =>
  typeof Notification !== 'undefined' && Notification.permission === 'granted';

const titleFor = (r, stage) => (stage === 3 ? `Overdue: ${r.title}` : `Furious: ${r.title}`);

let openHandler = null;

/**
 * Show a System_Notification for stage 2 or 3. Does nothing (and never throws)
 * when permission is not granted or the Notification API is missing.
 * Resolves to true when a notification was requested.
 */
export async function showReminderNotification(r, stage) {
  try {
    if (stage !== 2 && stage !== 3) return false;
    if (!granted()) return false;
    const body = SPOOKY_LINES[r.type]?.[stage] ?? SPOOKY_LINES.other[stage];
    const title = titleFor(r, stage);
    const options = { body, icon: ICON, tag: r.id, renotify: true, data: { id: r.id, stage } };
    const reg = await swRegistration();
    if (reg?.showNotification) {
      await reg.showNotification(title, options);
      return true;
    }
    const n = new Notification(title, options);
    n.onclick = () => {
      try { window.focus(); } catch { /* ignore */ }
      n.close();
      openHandler?.(r.id);
    };
    return true;
  } catch {
    return false;
  }
}

async function swRegistration() {
  try {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return null;
    // getRegistration resolves to undefined in dev, where no worker is registered.
    return (await navigator.serviceWorker.getRegistration()) ?? null;
  } catch {
    return null;
  }
}

/**
 * Register the callback that opens a reminder when its notification is selected.
 * Handles service-worker messages, a `?open=<id>` launch URL, and the
 * in-page Notification fallback. Returns an unsubscribe function.
 */
export function onNotificationOpen(handler) {
  openHandler = handler;
  const onMessage = (e) => {
    if (e.data?.type === OPEN_MESSAGE && e.data.id) handler(e.data.id);
  };
  try { navigator.serviceWorker?.addEventListener('message', onMessage); } catch { /* ignore */ }
  try {
    const url = new URL(window.location.href);
    const id = url.searchParams.get(OPEN_PARAM);
    if (id) {
      url.searchParams.delete(OPEN_PARAM);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      handler(id);
    }
  } catch { /* ignore */ }
  return () => {
    if (openHandler === handler) openHandler = null;
    try { navigator.serviceWorker?.removeEventListener('message', onMessage); } catch { /* ignore */ }
  };
}
