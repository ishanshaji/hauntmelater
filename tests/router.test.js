// Unit tests for the hash router. Validates: Requirements 24.3
import { describe, it, expect } from 'vitest';
import { VIEWS, viewFromHash, hashFor, titleFor } from '../src/router.js';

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

  describe('titleFor', () => {
    it('returns the onboarding title when not onboarded', () => {
      expect(titleFor({ onboarded: false, view: 'home' })).toBe('Welcome - Haunt Me Later');
      expect(titleFor({ onboarded: false, view: 'pages', pageTitle: 'Ritual Notes' })).toBe('Welcome - Haunt Me Later');
    });

    it.each([
      ['home', 'Home - Haunt Me Later'],
      ['calendar', 'Calendar - Haunt Me Later'],
      ['board', 'Board - Haunt Me Later'],
      ['pages', 'Grimoire - Haunt Me Later'],
      ['graveyard', 'Graveyard - Haunt Me Later'],
      ['settings', 'Settings - Haunt Me Later'],
    ])('resolves %s route to %j', (view, expected) => {
      expect(titleFor({ onboarded: true, view })).toBe(expected);
    });

    it('includes the page title for an open Grimoire page', () => {
      expect(titleFor({ onboarded: true, view: 'pages', pageTitle: 'Ritual Notes' }))
        .toBe('Ritual Notes - Grimoire - Haunt Me Later');
      expect(titleFor({ onboarded: true, view: 'pages', pageTitle: '  Spell List  ' }))
        .toBe('Spell List - Grimoire - Haunt Me Later');
    });

    it.each(['', '   ', null, undefined])('falls back to Grimoire title when pageTitle is %j', (pageTitle) => {
      expect(titleFor({ onboarded: true, view: 'pages', pageTitle })).toBe('Grimoire - Haunt Me Later');
    });

    it('ignores pageTitle on non-pages views', () => {
      expect(titleFor({ onboarded: true, view: 'calendar', pageTitle: 'Ritual Notes' }))
        .toBe('Calendar - Haunt Me Later');
    });

    it('falls back to Home title for unknown or missing views', () => {
      expect(titleFor({ onboarded: true, view: 'nope' })).toBe('Home - Haunt Me Later');
      expect(titleFor({ onboarded: true, view: undefined })).toBe('Home - Haunt Me Later');
      expect(titleFor()).toBe('Home - Haunt Me Later');
    });
  });
});
