import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { ghostPortrait, heroArt } from '../src/ghosts.js';
import { ghostGallery } from '../src/views/home.js';
import { TYPES } from '../src/logic.js';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = resolve(ROOT, 'public');

function extractArtPaths(html) {
  const paths = new Set();
  for (const [, srcset] of html.matchAll(/(?:image)?srcset="([^"]+)"/g)) {
    for (const part of srcset.split(',')) {
      const url = part.trim().split(/\s+/)[0];
      if (url.startsWith('/art/')) paths.add(url);
    }
  }
  for (const [, src] of html.matchAll(/\bsrc="(\/art\/[^"]+)"/g)) {
    paths.add(src);
  }
  return [...paths];
}

describe('responsive art markup', () => {
  it('ghostPortrait renders picture with WebP source, JPEG fallback, lazy loading, and dimensions for known types', () => {
    for (const type of ['study', 'health', 'money', 'other']) {
      const html = ghostPortrait(type, { sizes: '48px', draggable: false });
      expect(html).toContain('<picture>');
      expect(html).toContain(`<source type="image/webp" srcset="/art/${type}-128.webp 128w, /art/${type}-256.webp 256w, /art/${type}-520.webp 520w" sizes="48px">`);
      expect(html).toContain(`<img class="ghost-portrait" src="/art/${type}.jpg" srcset="/art/${type}-128.jpg 128w, /art/${type}-256.jpg 256w, /art/${type}.jpg 520w" sizes="48px" width="520" height="520" alt="" loading="lazy" decoding="async" draggable="false">`);

      for (const rel of extractArtPaths(html)) {
        expect(existsSync(resolve(PUBLIC_DIR, rel.slice(1))), `missing ${rel}`).toBe(true);
      }
    }
  });

  it('ghostPortrait defaults to lazy loading and falls back to plain img for unknown types', () => {
    const html = ghostPortrait('unknown-spirit');
    expect(html).not.toContain('<picture>');
    expect(html).toBe('<img class="ghost-portrait" src="/art/unknown-spirit.jpg" width="520" height="520" alt="" loading="lazy" decoding="async">');
  });

  it('ghostGallery passes responsive sizes to ghostPortrait for every ghost type', () => {
    const html = ghostGallery(TYPES);
    expect(html).toContain('<picture>');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('sizes="(max-width: 540px) 46vw, (max-width: 775px) 23vw, (max-width: 1320px) 19vw, 295px"');
  });

  it('heroArt renders picture with WebP source, JPEG fallback, intrinsic dimensions, and fetchpriority="high"', () => {
    const cases = [
      { name: 'manor', width: 1500, height: 844, className: 'scene-art', widths: [480, 900, 1500] },
      { name: 'graveyard', width: 1400, height: 788, className: 'scene-art', widths: [480, 900, 1400] },
      { name: 'threshold', width: 940, height: 1175, className: 'onboard-art', widths: [480, 760, 940] },
    ];

    for (const c of cases) {
      const html = heroArt(c.name);
      expect(html).toContain('<picture>');
      expect(html).toContain('type="image/webp"');
      expect(html).toContain(`class="${c.className}"`);
      expect(html).toContain(`width="${c.width}" height="${c.height}"`);
      expect(html).toContain('decoding="async"');
      expect(html).toContain('fetchpriority="high"');
      expect(html).not.toContain('loading="lazy"');
      for (const w of c.widths) {
        expect(html).toContain(`/art/${c.name}-${w}.webp ${w}w`);
      }
      for (const rel of extractArtPaths(html)) {
        expect(existsSync(resolve(PUBLIC_DIR, rel.slice(1))), `missing ${rel}`).toBe(true);
      }
    }
  });

  it('index.html includes a single responsive WebP hero preload hint referencing existing assets', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const preloads = [...html.matchAll(/<link\s+[^>]*rel="preload"[^>]*as="image"[^>]*>/gi)];
    expect(preloads).toHaveLength(1);

    const tag = preloads[0][0];
    expect(tag).toContain('type="image/webp"');
    expect(tag).toContain('fetchpriority="high"');
    expect(tag).toContain('imagesrcset="');
    expect(tag).toContain('imagesizes="');
    expect(tag.includes('/art/manor-') && tag.includes('/art/threshold-')).toBe(false);

    for (const rel of extractArtPaths(tag)) {
      expect(existsSync(resolve(PUBLIC_DIR, rel.slice(1))), `missing preloaded ${rel}`).toBe(true);
    }
  });
});
