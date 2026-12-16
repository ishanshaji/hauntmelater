import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CARD_OBSERVER_ROOT_MARGIN,
  ANIMATED_CARD_SELECTOR,
  createCardVisibilityObserver,
} from '../src/visibility.js';

const root = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

function makeElement(id) {
  const attrs = new Map();
  return {
    id,
    setAttribute(name, value) { attrs.set(name, String(value)); },
    removeAttribute(name) { attrs.delete(name); },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
    hasAttribute(name) { return attrs.has(name); },
  };
}

function makeFakeObserverClass() {
  const instances = [];
  class FakeIntersectionObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.observed = [];
      this.disconnectCount = 0;
      instances.push(this);
    }
    observe(el) {
      this.observed.push(el);
    }
    disconnect() {
      this.disconnectCount += 1;
      this.observed = [];
    }
    trigger(entries) {
      this.callback(entries, this);
    }
  }
  return { FakeIntersectionObserver, instances };
}

describe('CSS containment and off-screen animation pause rules', () => {
  const styleCss = read('src/style.css');
  const boardCss = read('src/styles/board.css');
  const graveyardCss = read('src/styles/graveyard.css');
  const pagesCss = read('src/styles/pages.css');

  it('adds content-visibility: auto and contain-intrinsic-size to .card in src/style.css', () => {
    const cardRule = styleCss.match(/\.card\s*\{[^}]*\}/)?.[0] ?? '';
    expect(cardRule).toContain('content-visibility: auto;');
    expect(cardRule).toMatch(/contain-intrinsic-size:\s*auto\s+\d+px;/);
  });

  it('adds content-visibility and contain-intrinsic-size to .board-card and .board-card.is-banished', () => {
    const boardCardRule = boardCss.match(/\.board-card\s*\{[^}]*\}/)?.[0] ?? '';
    expect(boardCardRule).toContain('content-visibility: auto;');
    expect(boardCardRule).toMatch(/contain-intrinsic-size:\s*auto\s+\d+px;/);

    const banishedRule = boardCss.match(/\.board-card\.is-banished\s*\{[^}]*\}/)?.[0] ?? '';
    expect(banishedRule).toMatch(/contain-intrinsic-size:\s*auto\s+\d+px;/);
  });

  it('adds content-visibility and contain-intrinsic-size to .tomb in src/styles/graveyard.css', () => {
    const tombRule = graveyardCss.match(/\.tomb\s*\{[^}]*\}/)?.[0] ?? '';
    expect(tombRule).toContain('content-visibility: auto;');
    expect(tombRule).toMatch(/contain-intrinsic-size:\s*auto\s+\d+px;/);
  });

  it('adds content-visibility, contain-intrinsic-size, and overflow-clip-margin: 6px to .pg-block', () => {
    const blockRule = pagesCss.match(/\.pg-block\s*\{[^}]*\}/)?.[0] ?? '';
    expect(blockRule).toContain('content-visibility: auto;');
    expect(blockRule).toMatch(/contain-intrinsic-size:\s*auto\s+\d+px;/);
    expect(blockRule).toContain('overflow-clip-margin: 6px;');
  });

  it('pauses off-screen card animations while excluding .exorcising and keeping gentleMode overrides', () => {
    expect(styleCss).toMatch(
      /:is\(\.card,\s*\.board-card,\s*\.pg-ghost\)\[data-offscreen="1"\]:not\(\.exorcising\)\s*:is\(\.ghost-portrait,\s*\.portrait-frame\)\s*\{\s*animation-play-state:\s*paused;\s*\}/,
    );
    expect(styleCss).toContain(':root[data-gentle="1"] :is(.ghost-portrait, .portrait-frame, .exorcising) { animation: none !important; }');
    expect(styleCss).toContain('@media (prefers-reduced-motion: reduce)');
  });
});

describe('createCardVisibilityObserver (src/visibility.js)', () => {
  it('configures IntersectionObserver with 100px vertical rootMargin and toggles data-offscreen', () => {
    const { FakeIntersectionObserver, instances } = makeFakeObserverClass();
    const visibility = createCardVisibilityObserver({ Observer: FakeIntersectionObserver });

    expect(instances).toHaveLength(1);
    const io = instances[0];
    expect(io.options).toEqual({ rootMargin: CARD_OBSERVER_ROOT_MARGIN });
    expect(CARD_OBSERVER_ROOT_MARGIN).toBe('100px 0px');

    const card1 = makeElement('c1');
    const card2 = makeElement('c2');
    let queriedSelector = null;
    const container = {
      querySelectorAll(sel) {
        queriedSelector = sel;
        return [card1, card2];
      },
    };

    visibility.observe(container);
    expect(queriedSelector).toBe(ANIMATED_CARD_SELECTOR);
    expect(io.disconnectCount).toBe(1);
    expect(io.observed).toEqual([card1, card2]);

    // First intersection report: card1 visible, card2 off-screen
    io.trigger([
      { target: card1, isIntersecting: true },
      { target: card2, isIntersecting: false },
    ]);
    expect(card1.hasAttribute('data-offscreen')).toBe(false);
    expect(card2.getAttribute('data-offscreen')).toBe('1');

    // Scroll down: card1 leaves viewport, card2 enters viewport
    io.trigger([
      { target: card1, isIntersecting: false },
      { target: card2, isIntersecting: true },
    ]);
    expect(card1.getAttribute('data-offscreen')).toBe('1');
    expect(card2.hasAttribute('data-offscreen')).toBe(false);
  });

  it('disconnects previous targets before re-observing and on explicit disconnect()', () => {
    const { FakeIntersectionObserver, instances } = makeFakeObserverClass();
    const visibility = createCardVisibilityObserver({ Observer: FakeIntersectionObserver });
    const io = instances[0];

    const firstBatch = [makeElement('a'), makeElement('b')];
    const secondBatch = [makeElement('c')];

    visibility.observe({ querySelectorAll: () => firstBatch });
    expect(io.disconnectCount).toBe(1);
    expect(io.observed).toEqual(firstBatch);

    visibility.observe({ querySelectorAll: () => secondBatch });
    expect(io.disconnectCount).toBe(2);
    expect(io.observed).toEqual(secondBatch);

    visibility.observe(null);
    expect(io.disconnectCount).toBe(3);
    expect(io.observed).toEqual([]);

    visibility.disconnect();
    expect(io.disconnectCount).toBe(4);
  });

  it('falls back to a safe no-op when IntersectionObserver is unavailable', () => {
    const visibility = createCardVisibilityObserver({ Observer: null });
    const card = makeElement('c1');
    expect(() => visibility.observe({ querySelectorAll: () => [card] })).not.toThrow();
    expect(() => visibility.disconnect()).not.toThrow();
    expect(card.hasAttribute('data-offscreen')).toBe(false);
  });
});

describe('src/main.js observer integration', () => {
  const mainSource = read('src/main.js');

  it('connects cardVisibility in render() and updateHomeResults()', () => {
    expect(mainSource).toContain("import { createCardVisibilityObserver } from './visibility.js';");
    expect(mainSource).toMatch(/region\.innerHTML\s*=\s*html;\s*cardVisibility\.observe\(region\);/);
    expect(mainSource).toMatch(/mainContentEl\.innerHTML\s*=\s*main;\s*cardVisibility\.observe\(mainContentEl\);/);
    expect(mainSource).toMatch(/if\s*\(!settings\.onboarded\)\s*\{\s*cardVisibility\.disconnect\(\);/);
  });
});
