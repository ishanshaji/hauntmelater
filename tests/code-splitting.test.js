import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const mainSource = readFileSync(resolve(root, 'src/main.js'), 'utf8');
const coreCss = readFileSync(resolve(root, 'src/style.css'), 'utf8');

const OFF_INITIAL_MODULES = [
  './backup.js',
  './ics.js',
  './calendar.js',
  './views/calendar.js',
  './board.js',
  './views/board.js',
  './pages.js',
  './views/pages.js',
  './views/games.js',
  './views/settings.js',
  './views/graveyard.js',
  './views/onboarding.js',
  './arcade.js',
];

const GRAVEYARD_ONLY_HELPERS = [
  'tombstoneSvg',
  'epitaph',
  'graveyardStats',
  'formatBanishedDate',
  'resurrectDraft',
];

const SPLIT_STYLESHEETS = [
  'src/styles/calendar.css',
  'src/styles/board.css',
  'src/styles/pages.css',
  'src/styles/games.css',
  'src/styles/settings.css',
  'src/styles/graveyard.css',
];

describe('Dynamic route code-splitting and split view CSS', () => {
  it('src/main.js has no static imports for off-initial-route modules, Graveyard helpers, or split stylesheets', () => {
    const staticImportLines = mainSource
      .split('\n')
      .filter((line) => /^\s*import\b/.test(line));
    const staticImportsBlock = staticImportLines.join('\n');

    for (const specifier of OFF_INITIAL_MODULES) {
      const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const staticPattern = new RegExp(`from\\s+['"]${escaped}['"]`);
      expect(staticImportsBlock, `Found forbidden static import of ${specifier} in src/main.js`).not.toMatch(staticPattern);
    }

    for (const helper of GRAVEYARD_ONLY_HELPERS) {
      expect(staticImportsBlock, `Found forbidden Graveyard-only static import ${helper} in src/main.js`).not.toMatch(
        new RegExp(`\\b${helper}\\b`),
      );
    }

    expect(staticImportsBlock).not.toMatch(/['"]\.\/styles\/[^'"]+\.css['"]/);
  });

  it('src/main.js loads off-initial-route controllers and tools via dynamic import()', () => {
    const requiredDynamicImports = [
      './views/calendar.js',
      './views/board.js',
      './views/pages.js',
      './views/games.js',
      './views/settings.js',
      './views/graveyard.js',
      './views/onboarding.js',
      './backup.js',
      './ics.js',
    ];
    for (const specifier of requiredDynamicImports) {
      const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(mainSource, `Missing dynamic import('${specifier}') in src/main.js`).toMatch(
        new RegExp(`import\\(\\s*['"]${escaped}['"]\\s*\\)`),
      );
    }

    const settingsSource = readFileSync(resolve(root, 'src/views/settings.js'), 'utf8');
    expect(settingsSource).toMatch(/import\s+['"]\.\.\/styles\/settings\.css['"]/);
    expect(settingsSource).toMatch(/from\s+['"]\.\.\/arcade\.js['"]/);

    const graveyardSource = readFileSync(resolve(root, 'src/views/graveyard.js'), 'utf8');
    expect(graveyardSource).toMatch(/import\s+['"]\.\.\/styles\/graveyard\.css['"]/);
  });

  it('extracts off-initial-route CSS into src/styles/*.css and removes those sections from src/style.css', () => {
    for (const relPath of SPLIT_STYLESHEETS) {
      const fullPath = resolve(root, relPath);
      expect(existsSync(fullPath), `Expected split stylesheet ${relPath} to exist`).toBe(true);
      expect(readFileSync(fullPath, 'utf8').trim().length).toBeGreaterThan(0);
    }

    const extractedSelectors = [
      '.cal-grid',
      '.board-cols',
      '.pg-blocks',
      '.banish-grid',
      '.memory-grid',
      '.setting-group',
      '.graveyard-scene',
    ];
    for (const selector of extractedSelectors) {
      expect(coreCss, `Expected ${selector} to be moved out of src/style.css`).not.toContain(selector);
    }
  });
});
