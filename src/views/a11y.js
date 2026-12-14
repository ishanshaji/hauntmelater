// Shared HTML-escaping and screen-reader-only text helpers for view templates.

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Formats escaped screen-reader-only context using the `.sr-only` utility class. */
export const srOnly = (text) => `<span class="sr-only">${esc(text)}</span>`;
