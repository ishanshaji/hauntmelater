// Pure iCalendar (RFC 5545) export. No DOM, no storage, no clock access.
// The current time is always passed in as `now` (ms since epoch).

const CRLF = '\r\n';
const MAX_OCTETS = 75;
const FREQ = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY' };

/**
 * Escape a TEXT value (RFC 5545 §3.3.11): backslash, semicolon, comma and newline.
 * CRLF and lone CR are treated as newlines, so they come back as "\n" after icsUnescape.
 */
export function icsEscape(text) {
  return String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Inverse of icsEscape. `\N` is accepted as a newline too; unknown escapes keep the character. */
export function icsUnescape(text) {
  return String(text ?? '').replace(/\\([\s\S])/g, (_, ch) => (ch === 'n' || ch === 'N' ? '\n' : ch));
}

/** UTF-8 length of one code point (lone surrogates encode as U+FFFD, 3 octets). */
function utf8Length(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x80) return 1;
  if (cp < 0x800) return 2;
  if (cp < 0x10000) return 3;
  return 4;
}

/**
 * Fold one content line (RFC 5545 §3.1): no physical line exceeds 75 octets,
 * continuation lines start with CRLF + space, and multi-byte characters are never split.
 */
export function foldLine(line) {
  const parts = [];
  let current = '';
  let octets = 0;
  let limit = MAX_OCTETS; // the leading space of a continuation line counts toward its 75
  for (const ch of String(line ?? '')) {
    const size = utf8Length(ch);
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
      limit = MAX_OCTETS - 1;
    }
    current += ch;
    octets += size;
  }
  parts.push(current);
  return parts.join(CRLF + ' ');
}

/** Inverse of foldLine: remove every line break followed by a single space or tab. */
export function unfoldLine(text) {
  return String(text ?? '').replace(/\r?\n[ \t]/g, '');
}

/** Format ms or an ISO string as a UTC DATE-TIME, e.g. 20261031T183000Z. Null when invalid. */
export function toIcsDate(value) {
  // new Date(null) is the epoch, so only numbers and non-empty strings count as dates.
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString().replace(/\.\d{3}/, '').replace(/[-:]/g, '');
}

/**
 * One VEVENT for `reminder` as folded lines joined by CRLF (no trailing CRLF).
 * SUMMARY = title, DESCRIPTION = note, DTSTART = dueAt in UTC, a VALARM at DTSTART,
 * and an RRULE when the reminder recurs. Returns null when dueAt is invalid.
 */
export function buildVEvent(reminder, now) {
  const start = toIcsDate(reminder?.dueAt);
  const stamp = toIcsDate(now);
  if (start === null || stamp === null) return null;
  const summary = icsEscape(reminder.title);
  const lines = [
    'BEGIN:VEVENT',
    `UID:${icsEscape(reminder.id ?? start)}@haunt-me-later`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${start}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${icsEscape(reminder.note ?? '')}`,
  ];
  const freq = FREQ[reminder.recurrence];
  if (freq) lines.push(`RRULE:FREQ=${freq}`);
  lines.push(
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${summary}`,
    'TRIGGER;RELATED=START:PT0S',
    'END:VALARM',
    'END:VEVENT',
  );
  return lines.map(foldLine).join(CRLF);
}

/**
 * Full VCALENDAR document for one reminder or an array of reminders, CRLF line
 * endings and a trailing CRLF. Reminders with an invalid dueAt are skipped.
 */
export function buildCalendar(reminders, now) {
  const list = Array.isArray(reminders) ? reminders : [reminders];
  const events = list.map((r) => buildVEvent(r, now)).filter((e) => e !== null);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Haunt Me Later//Calendar Export//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events,
    'END:VCALENDAR',
  ].join(CRLF) + CRLF;
}

export const ICS_FALLBACK_NAME = 'haunt-me-later-reminder.ics';

/**
 * Safe `.ics` filename from a reminder title: ASCII letters and digits joined by single
 * hyphens, lowercase, at most 60 characters. Falls back when nothing usable remains.
 */
export function icsFileName(title) {
  const slug = String(title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
  return slug ? `${slug}.ics` : ICS_FALLBACK_NAME;
}
