import { describe, it, expect } from 'vitest';
import { pagesView, renderEditableBlock } from '../src/views/pages.js';
import { renderGameStats } from '../src/views/games.js';

describe('Grimoire semantic view primitives', () => {
  it('wraps heading1 in h2 and heading2 in h3 with an editable textbox span inside', () => {
    const h1 = renderEditableBlock({ id: 'b1', kind: 'heading1', text: 'Ritual checklist' }, 'heading1', false);
    expect(h1).toMatch(/^<h2 class="pg-heading"><span class="pg-text" id="pg-text-b1"/);
    expect(h1).toContain('contenteditable="true"');
    expect(h1).toContain('role="textbox"');
    expect(h1).toContain('aria-multiline="false"');
    expect(h1).toMatch(/<\/span><\/h2>$/);

    const h2 = renderEditableBlock({ id: 'b2', kind: 'heading2', text: 'Evening prep' }, 'heading2', false);
    expect(h2).toMatch(/^<h3 class="pg-heading"><span class="pg-text" id="pg-text-b2"/);
    expect(h2).toMatch(/<\/span><\/h3>$/);

    const text = renderEditableBlock({ id: 'b3', kind: 'text', text: 'Notes' }, 'text', true);
    expect(text).toMatch(/^<span class="pg-text" id="pg-text-b3"/);
    expect(text).toContain('data-only="1"');
    expect(text).not.toContain('<h2');
    expect(text).not.toContain('<h3');
  });

  it('renders to-do checkboxes inside .pg-check-target bound to live task text via aria-labelledby', () => {
    const page = {
      id: 'p1',
      title: 'Untitled grimoire',
      icon: '👻',
      parentId: null,
      updatedAt: '2026-12-14T12:00:00.000Z',
      blocks: [
        { id: 'h1', kind: 'heading1', text: 'Ritual checklist' },
        { id: 't1', kind: 'todo', text: 'Light the candles', checked: false },
        { id: 't2', kind: 'todo', text: '', checked: true },
      ],
    };
    const html = pagesView({ pages: [page], openPageId: 'p1' });

    expect(html).toContain('<h1 id="view-title" tabindex="-1" class="sr-only">Untitled grimoire</h1>');
    expect(html).toContain('<h2 class="pg-heading"><span class="pg-text" id="pg-text-h1"');
    expect(html).not.toContain('aria-label="Done"');
    expect(html).toContain(
      '<label class="pg-check-target"><span id="pg-check-label-t1" class="sr-only">Mark task done:</span><input type="checkbox" class="pg-check" data-block="t1"  aria-labelledby="pg-check-label-t1 pg-text-t1"></label>',
    );
    expect(html).toContain('id="pg-text-t1"');
    expect(html).toContain('aria-labelledby="pg-check-label-t2 pg-text-t2"');
    expect(html).toContain('id="pg-check-label-t2" class="sr-only">Mark task done:</span>');
  });
});

describe('Haunted Arcade semantic stats helper', () => {
  it('renders a semantic dl without aria-hidden or aria-live', () => {
    const html = renderGameStats([
      { label: 'Hits', ref: 'hits', value: 0, suffix: ' / 5' },
      { label: 'Misses', ref: 'misses', value: 0 },
      { label: 'Time', ref: 'time', value: 15, suffix: 's' },
    ]);

    expect(html).toContain('<dl class="game-stats" aria-label="Game status">');
    expect(html).not.toContain('aria-hidden');
    expect(html).not.toContain('aria-live');
    expect(html).toContain('<dt>Hits</dt>');
    expect(html).toContain('<dd><strong data-ref="hits">0</strong> / 5</dd>');
    expect(html).toContain('<dt>Misses</dt>');
    expect(html).toContain('<dd><strong data-ref="misses">0</strong></dd>');
    expect(html).toContain('<dt>Time</dt>');
    expect(html).toContain('<dd><strong data-ref="time">15</strong>s</dd>');
  });
});
