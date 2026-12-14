// Hash router (Requirement 24.3). Pure: takes and returns strings, never touches window.
export const VIEWS = ['home', 'calendar', 'board', 'pages', 'graveyard', 'settings'];

const DEFAULT_VIEW = 'home';
const APP_TITLE = 'Haunt Me Later';
const VIEW_TITLES = {
  home: 'Home',
  calendar: 'Calendar',
  board: 'Board',
  pages: 'Grimoire',
  graveyard: 'Graveyard',
  settings: 'Settings',
};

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

// Descriptive document title for onboarding, each route, and open Grimoire pages (WCAG 2.4.2).
export function titleFor({ onboarded = true, view = DEFAULT_VIEW, pageTitle = null } = {}) {
  if (!onboarded) return `Welcome - ${APP_TITLE}`;
  const resolvedView = VIEWS.includes(view) ? view : DEFAULT_VIEW;
  const viewTitle = VIEW_TITLES[resolvedView];
  if (resolvedView === 'pages' && typeof pageTitle === 'string') {
    const clean = pageTitle.trim();
    if (clean) return `${clean} - ${viewTitle} - ${APP_TITLE}`;
  }
  return `${viewTitle} - ${APP_TITLE}`;
}
