// Hash router (Requirement 24.3). Pure: takes and returns strings, never touches window.
export const VIEWS = ['home', 'calendar', 'board', 'pages', 'graveyard', 'settings'];

const DEFAULT_VIEW = 'home';

// '#/calendar' -> 'calendar'. Also accepts '#calendar' and a trailing slash.
// Empty, missing or unknown hashes fall back to 'home'.
export function viewFromHash(hash) {
  if (typeof hash !== 'string') return DEFAULT_VIEW;
  const name = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  return VIEWS.includes(name) ? name : DEFAULT_VIEW;
}

// 'calendar' -> '#/calendar'. Unknown views map to the default view's hash.
export function hashFor(view) {
  return `#/${VIEWS.includes(view) ? view : DEFAULT_VIEW}`;
}
