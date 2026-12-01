// Unit tests for the hash router. Validates: Requirements 24.3
import { describe, it, expect } from 'vitest';
import { VIEWS, viewFromHash, hashFor } from '../src/router.js';

describe('router', () => {
  it('lists the six top-level views', () => {
    expect(VIEWS).toEqual(['home', 'calendar', 'board', 'pages', 'graveyard', 'settings']);
  });

  it.each(VIEWS)('round-trips %s through hashFor and viewFromHash', (view) => {
    expect(hashFor(view)).toBe(`#/${view}`);
    expect(viewFromHash(hashFor(view))).toBe(view);
  });

  it('accepts hashes without the slash and with a trailing slash', () => {
    expect(viewFromHash('#calendar')).toBe('calendar');
    expect(viewFromHash('#/board/')).toBe('board');
  });

  it.each(['', '#', '#/', '#/nope', '#/Calendar', 'calendar/extra', '#/home/x'])(
    'falls back to home for unknown hash %j',
    (hash) => {
      expect(viewFromHash(hash)).toBe('home');
    },
  );

  it('falls back to home for non-string input', () => {
    expect(viewFromHash(undefined)).toBe('home');
    expect(viewFromHash(null)).toBe('home');
    expect(viewFromHash(42)).toBe('home');
  });

  it('maps unknown views to the home hash', () => {
    expect(hashFor('nope')).toBe('#/home');
    expect(hashFor(undefined)).toBe('#/home');
  });
});
