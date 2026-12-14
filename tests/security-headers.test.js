import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');

const EXPECTED_META_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";

const EXPECTED_HTTP_CSP = `${EXPECTED_META_CSP}; frame-ancestors 'none'`;

describe('host security headers and HTML CSP meta policy', () => {
  it('configures global security headers and /sw.js no-cache in netlify.toml', () => {
    const netlify = readFileSync(resolve(ROOT, 'netlify.toml'), 'utf8');

    expect(netlify).toContain('for = "/*"');
    expect(netlify).toContain(`Content-Security-Policy = "${EXPECTED_HTTP_CSP}"`);
    expect(netlify).toContain('X-Frame-Options = "DENY"');
    expect(netlify).toContain('X-Content-Type-Options = "nosniff"');
    expect(netlify).toContain('Referrer-Policy = "strict-origin-when-cross-origin"');
    expect(netlify).toContain('for = "/sw.js"');
    expect(netlify).toContain('Cache-Control = "no-cache"');
    expect(netlify).not.toContain("'unsafe-inline'");
    expect(netlify).not.toContain("'unsafe-eval'");
  });

  it('configures matching security headers and /sw.js no-cache in vercel.json', () => {
    const vercel = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));

    const globalRule = vercel.headers.find((rule) => rule.source === '/(.*)');
    expect(globalRule).toBeDefined();
    const headerMap = Object.fromEntries(globalRule.headers.map((h) => [h.key, h.value]));

    expect(headerMap['Content-Security-Policy']).toBe(EXPECTED_HTTP_CSP);
    expect(headerMap['X-Frame-Options']).toBe('DENY');
    expect(headerMap['X-Content-Type-Options']).toBe('nosniff');
    expect(headerMap['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headerMap['Content-Security-Policy']).not.toContain("'unsafe-inline'");
    expect(headerMap['Content-Security-Policy']).not.toContain("'unsafe-eval'");

    const swRule = vercel.headers.find((rule) => rule.source === '/sw.js');
    expect(swRule).toBeDefined();
    expect(swRule.headers).toContainEqual({ key: 'Cache-Control', value: 'no-cache' });
  });

  it('includes a matching CSP meta tag without frame-ancestors in index.html', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

    const metaMatch = html.match(/<meta\s+[^>]*http-equiv="Content-Security-Policy"[^>]*>/i);
    expect(metaMatch).not.toBeNull();

    const contentMatch = metaMatch[0].match(/content="([^"]+)"/i);
    expect(contentMatch).not.toBeNull();
    expect(contentMatch[1]).toBe(EXPECTED_META_CSP);
    expect(contentMatch[1]).not.toContain('frame-ancestors');
    expect(contentMatch[1]).not.toContain("'unsafe-inline'");
    expect(contentMatch[1]).not.toContain("'unsafe-eval'");
  });
});
