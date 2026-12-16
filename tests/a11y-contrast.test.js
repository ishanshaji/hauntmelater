import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');

function readCss(relPath) {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

function parseRootTokens(css) {
  const rootMatch = css.match(/:root\s*\{([^}]+)\}/);
  expect(rootMatch, ':root block must exist in src/style.css').not.toBeNull();
  const tokens = {};
  for (const [, name, value] of rootMatch[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[name] = value.trim();
  }
  return tokens;
}

function resolveColor(value, tokens, depth = 0) {
  if (depth > 5) throw new Error(`Circular CSS var reference: ${value}`);
  const varMatch = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
  if (varMatch) {
    const resolved = tokens[varMatch[1]];
    if (!resolved) throw new Error(`Undefined CSS token: ${varMatch[1]}`);
    return resolveColor(resolved, tokens, depth + 1);
  }
  return value.trim();
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) throw new Error(`Expected 6-digit hex color, got: ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractRuleBlock(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm');
  const match = css.match(re);
  expect(match, `Expected CSS rule for "${selector}"`).not.toBeNull();
  return match[1];
}

describe('semantic interactive border token and WCAG 2.2 non-text contrast', () => {
  const styleCss = readCss('src/style.css');
  const pagesCss = readCss('src/styles/pages.css');
  const boardCss = readCss('src/styles/board.css');
  const gamesCss = readCss('src/styles/games.css');
  const settingsCss = readCss('src/styles/settings.css');
  const graveyardCss = readCss('src/styles/graveyard.css');
  const tokens = parseRootTokens(styleCss);

  it('defines --control-border and --control-border-hover in :root with >= 3.5:1 contrast across all interactive surfaces', () => {
    expect(tokens['--control-border']).toBeDefined();
    expect(tokens['--control-border-hover']).toBeDefined();

    const controlBorder = resolveColor(tokens['--control-border'], tokens);
    const controlBorderHover = resolveColor(tokens['--control-border-hover'], tokens);

    const hauntingBgMatch = extractRuleBlock(styleCss, '.haunting').match(/background\s*:\s*(#[0-9a-fA-F]{6})/);
    expect(hauntingBgMatch).not.toBeNull();
    const level3BgMatch = extractRuleBlock(boardCss, '.board-card.level-3').match(/background\s*:\s*(#[0-9a-fA-F]{6})/);
    expect(level3BgMatch).not.toBeNull();
    const btnHoverBgMatch = extractRuleBlock(styleCss, '.btn:not(:disabled):hover').match(/background\s*:\s*(#[0-9a-fA-F]{6})/);
    expect(btnHoverBgMatch).not.toBeNull();

    const surfaces = {
      '--ground': resolveColor(tokens['--ground'], tokens),
      '--surface': resolveColor(tokens['--surface'], tokens),
      '--raised': resolveColor(tokens['--raised'], tokens),
      '.haunting': hauntingBgMatch[1],
      '.board-card.level-3': level3BgMatch[1],
    };

    for (const [name, bg] of Object.entries(surfaces)) {
      const ratio = contrastRatio(controlBorder, bg);
      expect(ratio, `--control-border (${controlBorder}) vs ${name} (${bg})`).toBeGreaterThanOrEqual(3.5);

      const hoverRatio = contrastRatio(controlBorderHover, bg);
      expect(hoverRatio, `--control-border-hover (${controlBorderHover}) vs ${name} (${bg})`).toBeGreaterThanOrEqual(3.5);
    }

    const hoverOnBtnHover = contrastRatio(controlBorderHover, btnHoverBgMatch[1]);
    expect(hoverOnBtnHover, `--control-border-hover vs .btn:hover (${btnHoverBgMatch[1]})`).toBeGreaterThanOrEqual(3.5);
  });

  it('removes all hardcoded #596557 borders across stylesheets', () => {
    for (const [file, css] of [
      ['src/style.css', styleCss],
      ['src/styles/pages.css', pagesCss],
      ['src/styles/board.css', boardCss],
      ['src/styles/games.css', gamesCss],
      ['src/styles/settings.css', settingsCss],
      ['src/styles/graveyard.css', graveyardCss],
    ]) {
      expect(css, `${file} should not contain hardcoded #596557`).not.toMatch(/#596557/i);
    }
  });

  it('applies var(--control-border) to representative interactive controls across views', () => {
    const expectedControls = [
      [styleCss, '.btn'],
      [styleCss, '.home-search input'],
      [styleCss, '.chip'],
      [styleCss, '.gallery-card'],
      [styleCss, '.snooze-pick input'],
      [styleCss, '.switch'],
      [styleCss, '.sheet input:not([type]), .sheet input[type=datetime-local], .sheet textarea, .sheet select'],
      [styleCss, '.type-option'],
      [pagesCss, '.pg-item'],
      [pagesCss, '.pg-parent'],
      [pagesCss, '.pg-sub-link'],
      [pagesCss, '.pg-title'],
      [pagesCss, '.pg-icon > span[aria-hidden]'],
      [gamesCss, '.banish-cell'],
      [gamesCss, '.typing-field input'],
      [gamesCss, '.memory-card'],
    ];

    for (const [css, selector] of expectedControls) {
      const block = extractRuleBlock(css, selector);
      expect(block, `${selector} should use var(--control-border)`).toContain('var(--control-border)');
      expect(block, `${selector} should not use var(--line)`).not.toContain('var(--line)');
    }
  });

  it('keeps structural dividers on var(--line)', () => {
    const structuralRules = [
      [styleCss, '.sidebar'],
      [styleCss, '.topbar'],
      [styleCss, '.sheet'],
      [gamesCss, '.game-dialog'],
      [settingsCss, '.setting-group'],
      [graveyardCss, '.stats div + div'],
      [pagesCss, '.pg-sublist'],
      [pagesCss, '.pg-subpages'],
    ];

    for (const [css, selector] of structuralRules) {
      const block = extractRuleBlock(css, selector);
      expect(block, `${selector} should remain on var(--line)`).toContain('var(--line)');
      expect(block, `${selector} should not switch to var(--control-border)`).not.toContain('var(--control-border)');
    }
  });

  it('preserves high-contrast focus, selected, pressed, matched, and invalid state indicators', () => {
    expect(extractRuleBlock(styleCss, ':focus-visible')).toContain('2px solid var(--accent)');
    expect(extractRuleBlock(styleCss, '.chip[aria-pressed="true"]')).toContain('border-color: var(--accent)');
    expect(extractRuleBlock(styleCss, '.type input:checked + .type-option')).toContain('border-color: var(--accent)');
    expect(extractRuleBlock(styleCss, '.sheet input[aria-invalid="true"]')).toContain('border-color: var(--danger)');
    expect(extractRuleBlock(styleCss, '.snooze-pick input[aria-invalid="true"]')).toContain('border-color: var(--danger)');
    expect(extractRuleBlock(pagesCss, '.pg-title[aria-invalid="true"]')).toContain('border-color: var(--danger)');
    expect(extractRuleBlock(pagesCss, '.pg-icon input:checked + span')).toContain('border-color: var(--accent)');
    expect(extractRuleBlock(gamesCss, '.typing-field input[aria-invalid="true"]')).toContain('border: 2px dashed var(--danger)');
    expect(extractRuleBlock(gamesCss, '.memory-card.is-matched')).toContain('border: 2px solid var(--accent)');
  });

  it('keeps text color tokens unchanged and >= 4.5:1 on dark surfaces', () => {
    const textTokens = {
      '--ink': '#f0efeb',
      '--muted': '#bcc2b3',
      '--faint': '#a5ad9e',
    };
    const darkSurfaces = [
      resolveColor(tokens['--ground'], tokens),
      resolveColor(tokens['--surface'], tokens),
      resolveColor(tokens['--raised'], tokens),
    ];

    for (const [name, expectedHex] of Object.entries(textTokens)) {
      expect(resolveColor(tokens[name], tokens).toLowerCase()).toBe(expectedHex);
      for (const bg of darkSurfaces) {
        expect(contrastRatio(expectedHex, bg), `${name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
