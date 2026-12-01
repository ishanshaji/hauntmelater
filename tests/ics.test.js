import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  icsEscape, icsUnescape, foldLine, unfoldLine, buildVEvent, buildCalendar, icsFileName, ICS_FALLBACK_NAME,
} from '../src/ics.js';

describe('icsFileName', () => {
  it('slugs the title', () => {
    expect(icsFileName('Pay rent, NOW!')).toBe('pay-rent-now.ics');
    expect(icsFileName('Café ../../etc')).toBe('cafe-etc.ics');
  });
  it('falls back when nothing usable remains', () => {
    expect(icsFileName('')).toBe(ICS_FALLBACK_NAME);
    expect(icsFileName('👻👻')).toBe(ICS_FALLBACK_NAME);
    expect(icsFileName(undefined)).toBe(ICS_FALLBACK_NAME);
  });
  it('caps the length and never ends with a hyphen', () => {
    const name = icsFileName(`${'a'.repeat(59)} b`);
    expect(name).toBe(`${'a'.repeat(59)}.ics`);
  });
});

const encoder = new TextEncoder();

// Any Unicode scalar value except CR (U+000D) and lone surrogates (U+D800–U+DFFF),
// mixed with characters that need escaping and emoji, so they show up often.
const codePoint = fc.oneof(
  fc.integer({ min: 0x00, max: 0x0c }),
  fc.integer({ min: 0x0e, max: 0xd7ff }),
  fc.integer({ min: 0xe000, max: 0x10ffff }),
);
const char = fc.oneof(
  codePoint.map((cp) => String.fromCodePoint(cp)),
  fc.constantFrom(',', ';', '\\', '\n', ':', ' ', '👻', '🎃', 'é', 'n', 'N'),
);
const reminderText = fc.array(char, { maxLength: 200 }).map((chars) => chars.join(''));

// Feature: haunt-me-later-refinement, Property 5: iCalendar text round-trip
describe('Property 5: iCalendar text round-trip', () => {
  /** **Validates: Requirements 3.5** */
  it('unfold + unescape of a folded SUMMARY/DESCRIPTION returns the original text, lines ≤ 75 octets', () => {
    fc.assert(
      fc.property(reminderText, fc.constantFrom('SUMMARY:', 'DESCRIPTION:'), (text, prefix) => {
        const folded = foldLine(prefix + icsEscape(text));

        for (const physical of folded.split('\r\n')) {
          expect(encoder.encode(physical).length).toBeLessThanOrEqual(75);
        }

        const unfolded = unfoldLine(folded);
        expect(unfolded.startsWith(prefix)).toBe(true);
        expect(icsUnescape(unfolded.slice(prefix.length))).toBe(text);
      }),
      { numRuns: 200 },
    );
  });
});

// Unit tests for VEVENT / VCALENDAR output (Requirements 3.1, 3.2, 3.4)
describe('buildVEvent and buildCalendar output', () => {
  const NOW = Date.UTC(2026, 9, 1, 12, 0, 0); // 2026-10-01T12:00:00Z
  const DUE = Date.UTC(2026, 9, 31, 18, 30, 0); // 2026-10-31T18:30:00Z
  const reminder = (overrides = {}) => ({
    id: 'r-123',
    title: 'Pay rent, now; really',
    note: 'Line one\nback\\slash',
    dueAt: new Date(DUE).toISOString(),
    recurrence: 'none',
    ...overrides,
  });
  const linesOf = (text) => unfoldLine(text).split('\r\n');

  it('contains the required VEVENT lines for a known reminder', () => {
    const lines = linesOf(buildVEvent(reminder(), NOW));
    expect(lines[0]).toBe('BEGIN:VEVENT');
    expect(lines[lines.length - 1]).toBe('END:VEVENT');
    expect(lines).toContain('SUMMARY:Pay rent\\, now\\; really');
    expect(lines).toContain('DESCRIPTION:Line one\\nback\\\\slash');
    expect(lines).toContain('DTSTART:20261031T183000Z');
    expect(lines).toContain('DTSTAMP:20261001T120000Z');
    expect(lines.some((l) => /^UID:.+/.test(l))).toBe(true);
    expect(lines.find((l) => l.startsWith('UID:'))).toContain('r-123');
  });

  it('includes a VALARM that triggers at DTSTART', () => {
    const lines = linesOf(buildVEvent(reminder(), NOW));
    const begin = lines.indexOf('BEGIN:VALARM');
    const end = lines.indexOf('END:VALARM');
    expect(begin).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(begin);
    const alarm = lines.slice(begin, end);
    expect(alarm).toContain('ACTION:DISPLAY');
    expect(alarm).toContain('TRIGGER;RELATED=START:PT0S');
  });

  it('accepts dueAt as milliseconds', () => {
    expect(linesOf(buildVEvent(reminder({ dueAt: DUE }), NOW))).toContain('DTSTART:20261031T183000Z');
  });

  it.each([
    ['daily', 'RRULE:FREQ=DAILY'],
    ['weekly', 'RRULE:FREQ=WEEKLY'],
    ['monthly', 'RRULE:FREQ=MONTHLY'],
  ])('adds an RRULE for recurrence %s', (recurrence, rrule) => {
    const lines = linesOf(buildVEvent(reminder({ recurrence }), NOW));
    expect(lines.filter((l) => l.startsWith('RRULE:'))).toEqual([rrule]);
  });

  it('adds no RRULE for recurrence none', () => {
    const lines = linesOf(buildVEvent(reminder({ recurrence: 'none' }), NOW));
    expect(lines.some((l) => l.startsWith('RRULE'))).toBe(false);
  });

  it('buildCalendar wraps events in VCALENDAR with CRLF line endings', () => {
    const cal = buildCalendar(reminder(), NOW);
    expect(cal.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(cal.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(cal).toContain('\r\nVERSION:2.0\r\n');
    expect(cal).toContain('\r\nBEGIN:VEVENT\r\n');
    expect(cal).toContain('\r\nEND:VEVENT\r\n');
    // Every line break is CRLF: no bare LF or bare CR.
    expect(/(?<!\r)\n/.test(cal)).toBe(false);
    expect(/\r(?!\n)/.test(cal)).toBe(false);
  });

  it('buildCalendar skips reminders with an invalid dueAt', () => {
    const cal = buildCalendar([reminder(), reminder({ id: 'bad', dueAt: 'not a date' })], NOW);
    expect(cal.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it('folds a long ASCII line at exactly 75 octets with single-space continuations', () => {
    const title = 'x'.repeat(200);
    const event = buildVEvent(reminder({ title }), NOW);
    const physical = event.split('\r\n');
    const start = physical.findIndex((l) => l.startsWith('SUMMARY:'));
    expect(encoder.encode(physical[start]).length).toBe(75);
    const continuations = [];
    for (let i = start + 1; physical[i].startsWith(' '); i++) continuations.push(physical[i]);
    expect(continuations.length).toBeGreaterThan(0);
    for (const line of continuations) {
      expect(line[0]).toBe(' ');
      expect(line[1]).not.toBe(' ');
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(continuations.slice(0, -1).every((l) => encoder.encode(l).length === 75)).toBe(true);
    expect(linesOf(event)).toContain(`SUMMARY:${title}`);
  });

  it('never splits a multi-byte character when folding', () => {
    const text = 'SUMMARY:' + 'é👻'.repeat(60);
    const physical = foldLine(text).split('\r\n');
    expect(physical.length).toBeGreaterThan(1);
    const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (const line of physical) {
      expect(loneSurrogate.test(line)).toBe(false);
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(unfoldLine(physical.join('\r\n'))).toBe(text);
  });

  it.each([['not a date'], [undefined], [null], [NaN], ['']])('returns null for invalid dueAt %s', (dueAt) => {
    expect(buildVEvent(reminder({ dueAt }), NOW)).toBeNull();
  });
});
