import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const styleCss = readFileSync(resolve(process.cwd(), 'src/style.css'), 'utf8');

function ruleBody(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = styleCss.match(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'm'));
  return match ? match[1] : '';
}

describe('Onboarding .ob-actions layout under WCAG 2.2 SC 1.4.12 text spacing', () => {
  it('constrains .ob-actions grid track to minmax(0, max-content) and caps width at 100%', () => {
    const obActions = ruleBody('.ob-actions');
    expect(obActions).toContain('grid-template-columns: minmax(0, max-content);');
    expect(obActions).toContain('max-width: 100%;');
  });

  it('allows .ob-actions .btn text to wrap without max-content min-width on .btn.ghosty', () => {
    const obBtn = ruleBody('.ob-actions .btn');
    expect(obBtn).toContain('min-width: 0;');
    expect(obBtn).toContain('max-width: 100%;');
    expect(obBtn).toContain('text-align: left;');

    const obGhosty = ruleBody('.ob-actions .btn.ghosty');
    expect(obGhosty).not.toContain('min-width: max-content');
  });

  it('guards .ob-actions .row and its label span against horizontal overflow', () => {
    const obRow = ruleBody('.ob-actions .row');
    expect(obRow).toContain('width: min(100%, 320px);');

    const obRowSpan = ruleBody('.ob-actions .row > span');
    expect(obRowSpan).toContain('min-width: 0;');
    expect(obRowSpan).toContain('overflow-wrap: break-word;');
  });
});
