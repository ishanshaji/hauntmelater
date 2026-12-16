import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const PRECACHE_PLACEHOLDER = 'const PRECACHE_ASSETS = [];';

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
  plugins: [injectSwPrecacheManifest()],
  test: { include: ['tests/**/*.test.js'] },
});
