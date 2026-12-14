import { describe, it, expect } from 'vitest';
import { srOnly } from '../src/views/a11y.js';
import { ghostGallery } from '../src/views/home.js';
import { calendarView } from '../src/views/calendar.js';
import { TYPES, STAGE_NAMES } from '../src/logic.js';

/** Strips HTML tags and normalizes whitespace (mimics DOM textContent). */
const stripTags = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** Removes aria-hidden elements before stripping tags (mimics accessible name from content). */
const accessibleText = (html) =>
  stripTags(html.replace(/<[^>]+aria-hidden="true"[^>]*>.*?<\/[^>]+>/gs, ''));

/** Removes both aria-hidden and .sr-only elements (mimics visible label text). */
const visibleText = (html) =>
  accessibleText(html.replace(/<span class="sr-only">.*?<\/span>/gs, ''));

describe('srOnly helper', () => {
  it('wraps escaped text in a .sr-only span', () => {
    expect(srOnly(', summon ghost')).toBe('<span class="sr-only">, summon ghost</span>');
    expect(srOnly('<script>&"test"</script>')).toBe(
      '<span class="sr-only">&lt;script&gt;&amp;&quot;test&quot;&lt;/script&gt;</span>',
    );
  });
});

describe('Home ghostGallery accessible names (WCAG 2.2 SC 2.5.3)', () => {
  it('omits aria-label and starts each gallery-card name with visible label and ghost name', () => {
    const html = ghostGallery(TYPES);
    const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
    expect(buttons).toHaveLength(Object.keys(TYPES).length);

    for (const [, attrs, inner] of buttons) {
      expect(attrs).not.toContain('aria-label=');
      expect(attrs).toContain('type="button"');
      expect(attrs).toContain('class="gallery-card"');

      const typeMatch = attrs.match(/data-type="([^"]+)"/);
      expect(typeMatch).not.toBeNull();
      const info = TYPES[typeMatch[1]];

      const vis = visibleText(inner);
      const acc = accessibleText(inner);
      expect(vis).toBe(`${info.label} ${info.ghost}`);
      expect(acc.startsWith(vis)).toBe(true);
      expect(acc).toContain('summon ghost');
    }
  });
});

describe('Calendar view accessible names and day buttons (WCAG 2.2 SC 2.5.3)', () => {
  const now = new Date(2026, 5, 15, 10, 0).getTime(); // Mon Jun 15, 2026 10:00
  const reminders = [
    {
      id: 'r1',
      title: 'Pay rent',
      type: 'money',
      dueAt: new Date(2026, 5, 15, 14, 30).toISOString(), // today, 4.5h left -> Restless (1)
      snoozeCount: 0,
      status: 'active',
      completedAt: null,
    },
    {
      id: 'r2',
      title: 'Read chapter 4',
      type: 'study',
      dueAt: new Date(2026, 5, 18, 9, 0).toISOString(), // future -> Calm (0)
      snoozeCount: 0,
      status: 'active',
      completedAt: null,
    },
    {
      id: 'r3',
      title: 'Finished task',
      type: 'other',
      dueAt: new Date(2026, 5, 10, 9, 0).toISOString(),
      snoozeCount: 0,
      status: 'done',
      completedAt: new Date(2026, 5, 14, 16, 0).toISOString(), // yesterday
    },
  ];

  const html = calendarView({
    reminders,
    now,
    year: 2026,
    month: 5,
    showBanished: true,
    expandedDay: null,
  });

  it('removes aria-label and tabindex from .cal-day gridcell containers while keeping empty-area data-action on summonable days', () => {
    const cells = [...html.matchAll(/<div class="cal-day([^"]*)"([^>]*)>/g)];
    expect(cells).toHaveLength(42);

    for (const [, classes, attrs] of cells) {
      expect(attrs).toContain('role="gridcell"');
      expect(attrs).not.toContain('aria-label=');
      expect(attrs).not.toContain('tabindex=');
      if (classes.includes('can-summon')) {
        expect(attrs).toContain('data-action="cal-day"');
      } else {
        expect(attrs).not.toContain('data-action="cal-day"');
      }
    }
  });

  it('renders summonable .cal-date controls as native buttons starting with the day number', () => {
    const todayBtn = html.match(/<button\b([^>]*class="cal-date"[^>]*data-day="2026-06-15"[^>]*)>([\s\S]*?)<\/button>/);
    expect(todayBtn).not.toBeNull();
    expect(todayBtn[1]).toContain('type="button"');
    expect(todayBtn[1]).toContain('data-action="cal-day"');
    expect(todayBtn[1]).not.toContain('aria-label=');
    expect(visibleText(todayBtn[2])).toBe('15');
    const todayAcc = accessibleText(todayBtn[2]);
    expect(todayAcc.startsWith('15')).toBe(true);
    expect(todayAcc).toContain('today');
    expect(todayAcc).toContain('1 reminder');
    expect(todayAcc).toContain('summon ghost');

    const futureBtn = html.match(/<button\b([^>]*class="cal-date"[^>]*data-day="2026-06-18"[^>]*)>([\s\S]*?)<\/button>/);
    expect(futureBtn).not.toBeNull();
    expect(visibleText(futureBtn[2])).toBe('18');
    const futureAcc = accessibleText(futureBtn[2]);
    expect(futureAcc.startsWith('18')).toBe(true);
    expect(futureAcc).not.toContain('today');
    expect(futureAcc).toContain('1 reminder');
    expect(futureAcc).toContain('summon ghost');
  });

  it('renders past .cal-date elements as non-interactive spans with sr-only date and count context', () => {
    expect(html).not.toMatch(/<button\b[^>]*data-day="2026-06-14"/);
    const pastCell = html.match(/<div class="cal-day[^"]*"[^>]*data-day="2026-06-14"[^>]*>([\s\S]*?)<\/div>/);
    expect(pastCell).not.toBeNull();
    const pastSpan = pastCell[1].match(/<span class="cal-date">(\d+<span class="sr-only">[\s\S]*?<\/span>)<\/span>/);
    expect(pastSpan).not.toBeNull();
    expect(visibleText(pastSpan[1])).toBe('14');
    const pastAcc = accessibleText(pastSpan[1]);
    expect(pastAcc.startsWith('14')).toBe(true);
    expect(pastAcc).toContain('0 reminders');
    expect(pastAcc).toContain('1 banished ghost');
    expect(pastAcc).not.toContain('summon ghost');
  });

  it('renders .cal-item buttons without aria-label or aria-hidden on .cal-time, with sr-only stage and edit context', () => {
    const items = [...html.matchAll(/<button\b([^>]*class="cal-item[^"]*"[^>]*)>([\s\S]*?)<\/button>/g)];
    expect(items).toHaveLength(2);

    const [todayItem, futureItem] = items;
    for (const [, attrs, inner] of items) {
      expect(attrs).not.toContain('aria-label=');
      expect(inner).not.toContain('aria-hidden="true"');
    }

    const todayVis = visibleText(todayItem[2]);
    const todayAcc = accessibleText(todayItem[2]);
    expect(todayVis).toContain('Pay rent');
    expect(todayAcc.startsWith(todayVis)).toBe(true);
    expect(todayAcc).toContain(STAGE_NAMES[1]);
    expect(todayAcc).toContain('edit reminder');

    // Simulate mobile where .cal-time is display: none
    const todayMobileInner = todayItem[2].replace(/<span class="cal-time">[\s\S]*?<\/span>/, '');
    expect(visibleText(todayMobileInner)).toBe('Pay rent');
    expect(accessibleText(todayMobileInner).startsWith('Pay rent')).toBe(true);

    const futureVis = visibleText(futureItem[2]);
    const futureAcc = accessibleText(futureItem[2]);
    expect(futureVis).toContain('Read chapter 4');
    expect(futureAcc.startsWith(futureVis)).toBe(true);
    expect(futureAcc).toContain(STAGE_NAMES[0]);
    expect(futureAcc).toContain('edit reminder');
  });
});
