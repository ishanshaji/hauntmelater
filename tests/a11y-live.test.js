import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createLiveAnnouncer } from '../src/a11y-live.js';
import { calendarView, formatMonthLabel } from '../src/views/calendar.js';

function createFakeDocument() {
  const appended = [];
  return {
    appended,
    body: {
      append(el) {
        appended.push(el);
      },
    },
    createElement(tag) {
      const attrs = new Map();
      return {
        tagName: tag.toUpperCase(),
        className: '',
        textContent: '',
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      };
    },
  };
}

describe('Shared dual-channel live-region helper (src/a11y-live.js)', () => {
  it('mounts persistent polite and assertive .sr-only regions on document.body with ARIA22/ARIA19 attributes', () => {
    const doc = createFakeDocument();
    const { polite, assertive } = createLiveAnnouncer(doc);

    expect(doc.appended).toEqual([polite, assertive]);

    expect(polite.className).toBe('sr-only');
    expect(polite.getAttribute('role')).toBe('status');
    expect(polite.getAttribute('aria-live')).toBe('polite');
    expect(polite.getAttribute('aria-atomic')).toBe('true');

    expect(assertive.className).toBe('sr-only');
    expect(assertive.getAttribute('role')).toBe('alert');
    expect(assertive.getAttribute('aria-live')).toBe('assertive');
    expect(assertive.getAttribute('aria-atomic')).toBe('true');
  });

  it('cancels pending timers per channel so rapid consecutive updates announce only the latest message', () => {
    vi.useFakeTimers();
    try {
      const doc = createFakeDocument();
      const { polite, assertive, announce } = createLiveAnnouncer(doc, { delayMs: 50 });

      // Simulate 3 rapid Next month clicks within 50 ms
      announce('January 2027');
      vi.advanceTimersByTime(15);
      announce('February 2027');
      vi.advanceTimersByTime(15);
      announce('March 2027');

      // Nothing written yet before 50 ms after the last call
      expect(polite.textContent).toBe('');

      // At 49 ms after last call, still empty
      vi.advanceTimersByTime(49);
      expect(polite.textContent).toBe('');

      // At 50 ms after last call, only the final message is written
      vi.advanceTimersByTime(1);
      expect(polite.textContent).toBe('March 2027');
      expect(assertive.textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps polite and assertive channels independent so neither cancels the other', () => {
    vi.useFakeTimers();
    try {
      const doc = createFakeDocument();
      const { polite, assertive, announce } = createLiveAnnouncer(doc, { delayMs: 50 });

      announce('Page title restored to “Notes”.', 'polite');
      vi.advanceTimersByTime(20);
      announce('Page not saved', 'assertive');

      vi.advanceTimersByTime(30);
      expect(polite.textContent).toBe('Page title restored to “Notes”.');
      expect(assertive.textContent).toBe('');

      vi.advanceTimersByTime(20);
      expect(assertive.textContent).toBe('Page not saved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears textContent first so identical consecutive announcements re-trigger assistive tech', () => {
    vi.useFakeTimers();
    try {
      const doc = createFakeDocument();
      const { polite, announce } = createLiveAnnouncer(doc, { delayMs: 50 });

      announce('Page saved');
      vi.advanceTimersByTime(50);
      expect(polite.textContent).toBe('Page saved');

      announce('Page saved');
      expect(polite.textContent).toBe('');
      vi.advanceTimersByTime(50);
      expect(polite.textContent).toBe('Page saved');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Calendar month label helper and #cal-month markup (src/views/calendar.js)', () => {
  it('exports formatMonthLabel matching #cal-month text and removes aria-live from #cal-month', () => {
    const html = calendarView({
      reminders: [],
      now: new Date(2026, 11, 16, 10, 0).getTime(),
      year: 2027,
      month: 0,
      showBanished: false,
      expandedDay: null,
    });

    const expected = formatMonthLabel(2027, 0);
    expect(expected).toContain('2027');
    expect(html).toContain(`<h2 id="cal-month">${expected}</h2>`);
    expect(html).not.toMatch(/<h2[^>]*id="cal-month"[^>]*aria-live/);
  });
});

describe('Live-region announcement wiring guardrails (src/main.js)', () => {
  const mainSource = readFileSync(resolve(process.cwd(), 'src/main.js'), 'utf8');

  it('uses createLiveAnnouncer and routes Grimoire/Calendar status and error announcements appropriately', () => {
    expect(mainSource).toContain("import { createLiveAnnouncer } from './a11y-live.js';");
    expect(mainSource).toContain('createLiveAnnouncer(document)');

    // Grimoire save status announces polite on save and assertive on failure, not on every keystroke
    const flushBlock = mainSource.slice(
      mainSource.indexOf('function flushPageSave('),
      mainSource.indexOf('function schedulePageSave('),
    );
    expect(flushBlock).toContain("announce('Page saved')");
    expect(flushBlock).toContain("announce('Page not saved', 'assertive')");

    const scheduleBlock = mainSource.slice(
      mainSource.indexOf('function schedulePageSave('),
      mainSource.indexOf('function cancelPageSave('),
    );
    expect(scheduleBlock).not.toContain('announce(');

    // Move-error uses assertive channel
    const movePageBlock = mainSource.slice(
      mainSource.indexOf('function moveGrimoirePage('),
      mainSource.indexOf('function closeGrimoirePage('),
    );
    expect(movePageBlock).toContain("announce(msg, 'assertive')");

    // Calendar navigation announces formatted month label
    const calNavBlock = mainSource.slice(
      mainSource.indexOf('function moveCalendarActiveDay('),
      mainSource.indexOf('function summonOnDay('),
    );
    expect(calNavBlock).toContain('cal.formatMonthLabel(');
  });
});
