import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');

function extractHead(html) {
  const match = html.match(/<head>([\s\S]*?)<\/head>/i);
  expect(match).not.toBeNull();
  return match[1];
}

function extractFontPreloadLinks(headHtml) {
  const links = headHtml.match(/<link\b[^>]*\brel="preload"[^>]*>/gi) ?? [];
  return links.map((tag) => {
    const href = tag.match(/\bhref="([^"]+)"/i)?.[1] ?? null;
    const as = tag.match(/\bas="([^"]+)"/i)?.[1] ?? null;
    const type = tag.match(/\btype="([^"]+)"/i)?.[1] ?? null;
    const hasCrossorigin = /\bcrossorigin(?:="[^"]*")?\b/i.test(tag);
    return { tag, href, as, type, hasCrossorigin };
  });
}

describe('production dist/index.html critical font preloads', () => {
  let outDir = '';
  let builtIndexHtml = '';
  let emittedWoff2Paths = [];

  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'hml-font-preload-'));
    await build({
      root: ROOT,
      configFile: resolve(ROOT, 'vite.config.js'),
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true },
    });
    builtIndexHtml = readFileSync(resolve(outDir, 'index.html'), 'utf8');
    emittedWoff2Paths = readdirSync(resolve(outDir, 'assets'))
      .filter((name) => name.endsWith('.woff2'))
      .map((name) => `/assets/${name}`)
      .sort();
  }, 30_000);

  afterAll(() => {
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  it('preloads the three critical entry WOFF2 fonts with required attributes in deterministic order', () => {
    const headHtml = extractHead(builtIndexHtml);
    const preloads = extractFontPreloadLinks(headHtml);

    expect(preloads).toHaveLength(3);

    const hrefs = preloads.map((link) => link.href);
    expect(hrefs).toEqual([...hrefs].sort());
    expect(hrefs[0]).toMatch(/^\/assets\/creepster-latin-400-[^/]+\.woff2$/);
    expect(hrefs[1]).toMatch(/^\/assets\/inter-latin-400-[^/]+\.woff2$/);
    expect(hrefs[2]).toMatch(/^\/assets\/inter-latin-600-[^/]+\.woff2$/);

    for (const link of preloads) {
      expect(link.as).toBe('font');
      expect(link.type).toBe('font/woff2');
      expect(link.hasCrossorigin).toBe(true);
    }
  });

  it('resolves every preloaded href to an emitted .woff2 asset and preloads no non-entry fonts', () => {
    const headHtml = extractHead(builtIndexHtml);
    const preloads = extractFontPreloadLinks(headHtml);
    const preloadedHrefs = preloads.map((link) => link.href);

    for (const href of preloadedHrefs) {
      const assetPath = resolve(outDir, href.replace(/^\/+/, ''));
      expect(existsSync(assetPath)).toBe(true);
    }

    const entryStylesheetMatch = headHtml.match(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/i);
    expect(entryStylesheetMatch).not.toBeNull();
    const entryCss = readFileSync(resolve(outDir, entryStylesheetMatch[1].replace(/^\/+/, '')), 'utf8');
    const entryCssWoff2s = [...entryCss.matchAll(/url\(([^)]+\.woff2)\)/gi)]
      .map((m) => m[1].replace(/^['"]|['"]$/g, ''))
      .sort();

    expect(preloadedHrefs).toEqual(entryCssWoff2s);
    expect(preloadedHrefs).toEqual(emittedWoff2Paths);
  });

  it('appends font preload links after the Content-Security-Policy meta tag in <head>', () => {
    const headHtml = extractHead(builtIndexHtml);
    const cspIndex = headHtml.search(/<meta\s+[^>]*http-equiv="Content-Security-Policy"[^>]*>/i);
    expect(cspIndex).toBeGreaterThan(-1);

    const preloads = extractFontPreloadLinks(headHtml);
    expect(preloads.length).toBeGreaterThan(0);
    for (const link of preloads) {
      expect(headHtml.indexOf(link.tag)).toBeGreaterThan(cspIndex);
    }
  });

  it('respects a custom Vite base path for emitted font preload hrefs', async () => {
    const baseOutDir = mkdtempSync(join(tmpdir(), 'hml-font-preload-base-'));
    try {
      await build({
        root: ROOT,
        configFile: resolve(ROOT, 'vite.config.js'),
        base: '/haunt/',
        logLevel: 'silent',
        build: { outDir: baseOutDir, emptyOutDir: true },
      });

      const html = readFileSync(resolve(baseOutDir, 'index.html'), 'utf8');
      const preloads = extractFontPreloadLinks(extractHead(html));
      expect(preloads).toHaveLength(3);
      for (const link of preloads) {
        expect(link.href).toMatch(/^\/haunt\/assets\/[^/]+\.woff2$/);
        const relPath = link.href.slice('/haunt/'.length);
        expect(existsSync(resolve(baseOutDir, relPath))).toBe(true);
      }
    } finally {
      rmSync(baseOutDir, { recursive: true, force: true });
    }
  }, 30_000);
});
