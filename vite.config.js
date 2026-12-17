import { readFileSync, writeFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { defineConfig } from 'vite';

const PRECACHE_PLACEHOLDER = 'const PRECACHE_ASSETS = [];';
const WOFF2_URL_RE = /url\(\s*['"]?([^'")]+?\.woff2(?:[?#][^'")]+)?)['"]?\s*\)/gi;

function normalizeBasePrefix(base) {
  if (!base || base === '') return '';
  return base.endsWith('/') ? base : `${base}/`;
}

function resolveBundleFontPath(rawUrl, cssFileName, basePrefix, bundle) {
  const cleanUrl = rawUrl.split(/[?#]/, 1)[0];
  const candidates = [];

  if (basePrefix && cleanUrl.startsWith(basePrefix)) {
    candidates.push(cleanUrl.slice(basePrefix.length).replace(/^\/+/, ''));
  }
  if (cleanUrl.startsWith('/')) {
    candidates.push(cleanUrl.replace(/^\/+/, ''));
  } else {
    candidates.push(posix.normalize(posix.join(posix.dirname(cssFileName), cleanUrl)));
  }

  return candidates.find((candidate) => bundle[candidate]?.type === 'asset') ?? null;
}

function preloadCriticalFonts() {
  let basePrefix = '/';

  return {
    name: 'preload-critical-fonts',
    apply: 'build',
    configResolved(config) {
      basePrefix = normalizeBasePrefix(config.base);
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return;

        const entryCssFiles = new Set();
        const entryChunks = ctx.chunk
          ? [ctx.chunk]
          : Object.values(bundle).filter((item) => item.type === 'chunk' && item.isEntry);

        for (const chunk of entryChunks) {
          for (const cssFile of chunk.viteMetadata?.importedCss ?? []) {
            entryCssFiles.add(cssFile);
          }
        }

        const fontAssets = new Set();
        for (const cssFile of entryCssFiles) {
          const cssAsset = bundle[cssFile];
          if (!cssAsset || cssAsset.type !== 'asset') continue;
          const cssText =
            typeof cssAsset.source === 'string'
              ? cssAsset.source
              : Buffer.from(cssAsset.source).toString('utf8');

          for (const match of cssText.matchAll(WOFF2_URL_RE)) {
            const resolved = resolveBundleFontPath(match[1], cssFile, basePrefix, bundle);
            if (resolved) fontAssets.add(resolved);
          }
        }

        return [...fontAssets].sort().map((fileName) => ({
          tag: 'link',
          attrs: {
            rel: 'preload',
            href: `${basePrefix}${fileName.replace(/^\/+/, '')}`,
            as: 'font',
            type: 'font/woff2',
            crossorigin: true,
          },
          injectTo: 'head',
        }));
      },
    },
  };
}

function injectSwPrecacheManifest() {
  let outDir = '';
  let precacheAssets = [];

  return {
    name: 'inject-sw-precache-manifest',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle(_options, bundle) {
      precacheAssets = Object.keys(bundle)
        .map((fileName) => `/${fileName.replace(/^\/+/, '')}`)
        .filter((assetPath) => assetPath.startsWith('/assets/'))
        .sort();
    },
    closeBundle() {
      const swOutPath = resolve(outDir, 'sw.js');
      const source = readFileSync(swOutPath, 'utf8');
      if (!source.includes(PRECACHE_PLACEHOLDER)) {
        throw new Error(`Expected "${PRECACHE_PLACEHOLDER}" placeholder in ${swOutPath}`);
      }
      const injected = `const PRECACHE_ASSETS = ${JSON.stringify(precacheAssets, null, 2)};`;
      writeFileSync(swOutPath, source.replace(PRECACHE_PLACEHOLDER, () => injected), 'utf8');
    },
  };
}

export default defineConfig({
  plugins: [preloadCriticalFonts(), injectSwPrecacheManifest()],
  test: { include: ['tests/**/*.test.js'] },
});
