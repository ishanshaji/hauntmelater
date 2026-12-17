import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { build } from 'vite';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const SW_PATH = resolve(ROOT, 'public/sw.js');
const ORIGIN = 'https://hauntmelater.test';

const SAMPLE_INDEX_HTML = `<!doctype html>
<html>
<head>
  <script type="module" src="/assets/index-BdLmxnhZ.js"></script>
  <link rel="stylesheet" href="/assets/index-B1ieyrPf.css" />
</head>
<body><div id="app"></div></body>
</html>`;

const SAMPLE_BUNDLE_CSS = `
@font-face{font-family:'Creepster';src:url(/assets/creepster-latin-400-abc123.woff2) format('woff2');font-display:swap}
@font-face{font-family:'Inter';font-weight:400;src:url("/assets/inter-latin-400-def456.woff2") format('woff2');font-display:swap}
@font-face{font-family:'Inter';font-weight:600;src:url('/assets/inter-latin-600-ghi789.woff2') format('woff2');font-display:swap}
`;

function normalizeKey(req) {
  const raw = typeof req === 'string' ? req : req.url;
  const u = new URL(raw, ORIGIN);
  return u.origin === ORIGIN ? u.pathname + u.search : u.href;
}

function toBytes(body) {
  if (body === null || body === undefined) return new Uint8Array(0);
  if (body instanceof ArrayBuffer) return new Uint8Array(body.slice(0));
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
  }
  return new TextEncoder().encode(String(body));
}

function createMockResponse(body = '', { status = 200, statusText = '', headers = {}, type = 'basic', redirected = false } = {}) {
  const bytes = toBytes(body);
  const headerObj = headers instanceof Headers ? new Headers(headers) : new Headers(headers);
  const res = {
    status,
    statusText,
    ok: status >= 200 && status < 300,
    type,
    redirected,
    headers: headerObj,
    body,
    async text() {
      return new TextDecoder().decode(bytes);
    },
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    clone() {
      return createMockResponse(bytes, { status, statusText, headers: new Headers(headerObj), type, redirected });
    },
  };
  return res;
}

function createSwEnv(fetchImpl, { swCode, filename = 'public/sw.js' } = {}) {
  const listeners = new Map();
  const stores = new Map();
  const matchCalls = [];
  const putCalls = [];
  const addAllCalls = [];

  const getStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };

  const makeCache = (name) => {
    const store = getStore(name);
    return {
      async addAll(urls) {
        addAllCalls.push({ cache: name, urls: [...urls] });
        for (const u of urls) {
          const res = await fetchFn(u);
          if (!res.ok) throw new Error(`addAll failed for ${u}: ${res.status}`);
          store.set(normalizeKey(u), res.clone());
        }
      },
      async match(req, opts) {
        matchCalls.push({ cache: name, key: normalizeKey(req), opts });
        const hit = store.get(normalizeKey(req));
        return hit ? hit.clone() : undefined;
      },
      async put(req, res) {
        putCalls.push({ cache: name, key: normalizeKey(req), status: res.status });
        if (res.status === 206) {
          throw new TypeError('Partial response (status code 206) is unsupported');
        }
        store.set(normalizeKey(req), res.clone());
      },
      async delete(req) {
        return store.delete(normalizeKey(req));
      },
      async keys() {
        return [...store.keys()].map((key) => ({ url: new URL(key, ORIGIN).href }));
      },
    };
  };

  const caches = {
    async open(name) {
      return makeCache(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };

  const fetchFn = vi.fn(fetchImpl ?? (async (req) => {
    const key = normalizeKey(req);
    if (key === '/index.html' || key === '/') {
      return createMockResponse(SAMPLE_INDEX_HTML, { status: 200 });
    }
    if (key === '/assets/index-B1ieyrPf.css') {
      return createMockResponse(SAMPLE_BUNDLE_CSS, { status: 200 });
    }
    return createMockResponse(`body:${key}`, { status: 200 });
  }));

  const windows = [];
  const self = {
    location: new URL(ORIGIN),
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    skipWaiting: vi.fn(async () => {}),
    clients: {
      claim: vi.fn(async () => {}),
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async (url) => ({ url })),
    },
  };

  function MockResponse(body = null, init = {}) {
    return createMockResponse(body, init);
  }
  MockResponse.error = vi.fn(() => ({ status: 0, ok: false, type: 'error' }));

  const context = vm.createContext({
    self,
    caches,
    fetch: fetchFn,
    URL,
    Headers,
    Response: MockResponse,
    Set,
    Promise,
    encodeURIComponent,
  });

  const code = swCode ?? readFileSync(SW_PATH, 'utf8');
  vm.runInContext(code, context, { filename });

  async function dispatchExtendable(type, extra = {}) {
    const handler = listeners.get(type);
    expect(handler).toBeTypeOf('function');
    const waitPromises = [];
    const event = {
      ...extra,
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      },
    };
    handler(event);
    await Promise.all(waitPromises);
    return event;
  }

  async function dispatchFetch(url, { method = 'GET', mode = 'cors', headers = {} } = {}) {
    const handler = listeners.get(typeForFetch);
    expect(handler).toBeTypeOf('function');
    const waitPromises = [];
    let responded = false;
    let responsePromise = null;
    const request = {
      url: new URL(url, ORIGIN).href,
      method,
      mode,
      headers: new Headers(headers),
    };
    const event = {
      request,
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      },
      respondWith(p) {
        responded = true;
        responsePromise = Promise.resolve(p);
      },
    };
    handler(event);
    const response = responded ? await responsePromise : null;
    return {
      responded,
      response,
      waitAll: () => Promise.all(waitPromises),
    };
  }

  const typeForFetch = 'fetch';

  return {
    self,
    caches,
    stores,
    matchCalls,
    putCalls,
    addAllCalls,
    fetchFn,
    windows,
    MockResponse,
    dispatchExtendable,
    dispatchFetch,
  };
}

describe('public/sw.js service worker', () => {
  it('install caches core shell, fingerprinted /assets/* bundles, and bundled woff2 fonts, not /art/* or /audio/*', async () => {
    const env = createSwEnv();
    await env.dispatchExtendable('install');

    const cacheNames = await env.caches.keys();
    expect(cacheNames).toEqual(['hml-v5']);

    const cachedKeys = [...env.stores.get('hml-v5').keys()];
    expect(cachedKeys).toEqual([
      '/',
      '/index.html',
      '/manifest.webmanifest',
      '/icon.svg',
      '/icon-180.png',
      '/icon-192.png',
      '/icon-512.png',
      '/assets/index-BdLmxnhZ.js',
      '/assets/index-B1ieyrPf.css',
      '/assets/creepster-latin-400-abc123.woff2',
      '/assets/inter-latin-400-def456.woff2',
      '/assets/inter-latin-600-ghi789.woff2',
    ]);
    expect(cachedKeys.some((k) => k.startsWith('/art/'))).toBe(false);
    expect(cachedKeys.some((k) => k.startsWith('/audio/'))).toBe(false);
    expect(env.self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('activate deletes stale hml-* caches and preserves active caches and unrelated caches', async () => {
    const env = createSwEnv();
    env.stores.set('hml-v2', new Map());
    env.stores.set('hml-v3', new Map());
    env.stores.set('hml-runtime-v3', new Map());
    env.stores.set('hml-v4', new Map());
    env.stores.set('hml-runtime-v4', new Map());
    env.stores.set('hml-v5', new Map([['/index.html', createMockResponse('ok')]]));
    env.stores.set('hml-runtime-v5', new Map([['/audio/ambience.ogg', createMockResponse('old-audio')]]));
    env.stores.set('hml-runtime-v6', new Map([['/art/manor.jpg', createMockResponse('img')]]));
    env.stores.set('other-app-v1', new Map());

    await env.dispatchExtendable('activate');

    expect(await env.caches.keys()).toEqual(['hml-v5', 'hml-runtime-v6', 'other-app-v1']);
    expect(env.self.clients.claim).toHaveBeenCalledTimes(1);
  });

  it('fetch serves /assets/* cache-first without calling fetch() on a cache hit, and caches on miss', async () => {
    const env = createSwEnv();
    await env.dispatchExtendable('install');
    env.fetchFn.mockClear();

    // Cache hit for precached bundle
    const hit = await env.dispatchFetch('/assets/index-BdLmxnhZ.js');
    expect(hit.responded).toBe(true);
    expect(await hit.response.text()).toBe('body:/assets/index-BdLmxnhZ.js');
    expect(env.fetchFn).not.toHaveBeenCalled();
    expect(env.matchCalls).toContainEqual({
      cache: 'hml-v5',
      key: '/assets/index-BdLmxnhZ.js',
      opts: { ignoreVary: true },
    });

    // Cache miss for another fingerprinted asset
    const miss = await env.dispatchFetch('/assets/chunk-ABC123.js');
    expect(miss.responded).toBe(true);
    expect(await miss.response.text()).toBe('body:/assets/chunk-ABC123.js');
    expect(env.fetchFn).toHaveBeenCalledTimes(1);
    expect(env.stores.get('hml-v5').has('/assets/chunk-ABC123.js')).toBe(true);
  });

  it('fetch serves cached /art/* immediately (SWR) and revalidates in background', async () => {
    let networkVersion = 1;
    let resolveBgFetch;
    const bgFetchPromise = new Promise((resolve) => {
      resolveBgFetch = resolve;
    });

    const env = createSwEnv(async (req) => {
      const key = normalizeKey(req);
      if (key === '/art/manor.jpg' && networkVersion === 2) {
        return bgFetchPromise;
      }
      return createMockResponse(`${key}:v${networkVersion}`, { status: 200 });
    });

    // First visit to /art/manor.jpg (miss -> fetch and populate hml-runtime-v6)
    const first = await env.dispatchFetch('/art/manor.jpg');
    await first.waitAll();
    expect(first.responded).toBe(true);
    expect(await first.response.text()).toBe('/art/manor.jpg:v1');
    expect(env.stores.get('hml-runtime-v6').has('/art/manor.jpg')).toBe(true);

    // Second visit to /art/manor.jpg (hit -> returns cached v1 immediately while v2 is still pending!)
    networkVersion = 2;
    const second = await env.dispatchFetch('/art/manor.jpg');
    expect(second.responded).toBe(true);
    expect(await second.response.text()).toBe('/art/manor.jpg:v1');

    // Now finish background revalidation and verify runtime cache was updated to v2
    resolveBgFetch(createMockResponse('/art/manor.jpg:v2', { status: 200 }));
    await second.waitAll();
    const updated = await (await env.caches.open('hml-runtime-v6')).match('/art/manor.jpg');
    expect(await updated.text()).toBe('/art/manor.jpg:v2');
  });

  it('fetch caches full 200 /audio/* response in hml-runtime-v6 on Range miss and serves 206 slices online and offline with zero repeat fetches', async () => {
    let online = true;
    const audioPayload = '0123456789abcdefghij'; // 20 bytes
    const env = createSwEnv(async (req) => {
      if (!online) throw new Error('offline');
      // SW must fetch url.href without forwarding the Range header.
      expect(typeof req).toBe('string');
      return createMockResponse(audioPayload, {
        status: 200,
        headers: { 'Content-Type': 'audio/ogg' },
      });
    });

    // 1. Cache miss with open-ended Range: bytes=0-
    const first = await env.dispatchFetch('/audio/ambience.ogg', {
      headers: { Range: 'bytes=0-' },
    });
    expect(first.responded).toBe(true);
    expect(env.fetchFn).toHaveBeenCalledTimes(1);
    expect(env.fetchFn).toHaveBeenCalledWith(`${ORIGIN}/audio/ambience.ogg`);
    expect(first.response.status).toBe(206);
    expect(first.response.headers.get('content-range')).toBe('bytes 0-19/20');
    expect(first.response.headers.get('content-length')).toBe('20');
    expect(first.response.headers.get('accept-ranges')).toBe('bytes');
    expect(first.response.headers.get('content-type')).toBe('audio/ogg');
    expect(await first.response.text()).toBe(audioPayload);

    // Full 200 response is stored in hml-runtime-v6; cache.put() was never called with 206.
    expect(env.stores.get('hml-runtime-v6').has('/audio/ambience.ogg')).toBe(true);
    expect(env.putCalls).toEqual([
      { cache: 'hml-runtime-v6', key: '/audio/ambience.ogg', status: 200 },
    ]);
    expect(env.matchCalls).toContainEqual({
      cache: 'hml-runtime-v6',
      key: '/audio/ambience.ogg',
      opts: { ignoreVary: true },
    });

    // 2. Cache hit online with closed Range: bytes=4-9 -> zero repeat network fetches
    const sliceHit = await env.dispatchFetch('/audio/ambience.ogg', {
      headers: { Range: 'bytes=4-9' },
    });
    expect(env.fetchFn).toHaveBeenCalledTimes(1);
    expect(sliceHit.response.status).toBe(206);
    expect(sliceHit.response.headers.get('content-range')).toBe('bytes 4-9/20');
    expect(sliceHit.response.headers.get('content-length')).toBe('6');
    expect(sliceHit.response.headers.get('accept-ranges')).toBe('bytes');
    expect(sliceHit.response.headers.get('content-type')).toBe('audio/ogg');
    expect(await sliceHit.response.text()).toBe('456789');

    // 3. Cache hit offline with suffix Range: bytes=-5 -> zero network fetches
    online = false;
    const offlineSlice = await env.dispatchFetch('/audio/ambience.ogg', {
      headers: { Range: 'bytes=-5' },
    });
    expect(env.fetchFn).toHaveBeenCalledTimes(1);
    expect(offlineSlice.response.status).toBe(206);
    expect(offlineSlice.response.headers.get('content-range')).toBe('bytes 15-19/20');
    expect(offlineSlice.response.headers.get('content-length')).toBe('5');
    expect(await offlineSlice.response.text()).toBe('fghij');

    // 4. Cache hit offline without Range header returns full 200 response
    const offlineFull = await env.dispatchFetch('/audio/ambience.ogg');
    expect(env.fetchFn).toHaveBeenCalledTimes(1);
    expect(offlineFull.response.status).toBe(200);
    expect(await offlineFull.response.text()).toBe(audioPayload);
  });

  it('fetch returns 416 Range Not Satisfiable for out-of-bounds or invalid /audio/* byte ranges', async () => {
    const audioPayload = '0123456789'; // 10 bytes
    const env = createSwEnv(async () => createMockResponse(audioPayload, {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    }));

    // Out-of-bounds start (start >= total)
    const oob = await env.dispatchFetch('/audio/ghost-moan.mp3', {
      headers: { Range: 'bytes=10-15' },
    });
    expect(oob.response.status).toBe(416);
    expect(oob.response.headers.get('content-range')).toBe('bytes */10');

    // Inverted range (end < start)
    const inverted = await env.dispatchFetch('/audio/ghost-moan.mp3', {
      headers: { Range: 'bytes=8-3' },
    });
    expect(inverted.response.status).toBe(416);
    expect(inverted.response.headers.get('content-range')).toBe('bytes */10');

    // Malformed range
    const malformed = await env.dispatchFetch('/audio/ghost-moan.mp3', {
      headers: { Range: 'bytes=-' },
    });
    expect(malformed.response.status).toBe(416);
    expect(malformed.response.headers.get('content-range')).toBe('bytes */10');

    // Range with end beyond total clamps to total - 1
    const clamped = await env.dispatchFetch('/audio/ghost-moan.mp3', {
      headers: { Range: 'bytes=7-999' },
    });
    expect(clamped.response.status).toBe(206);
    expect(clamped.response.headers.get('content-range')).toBe('bytes 7-9/10');
    expect(clamped.response.headers.get('content-length')).toBe('3');
    expect(await clamped.response.text()).toBe('789');
  });

  it('fetch passes through non-200 /audio/* network responses without calling cache.put() and returns Response.error() offline when uncached', async () => {
    let online = true;
    const env = createSwEnv(async (req) => {
      if (!online) throw new Error('offline');
      const key = normalizeKey(req);
      if (key === '/audio/range.mp3') {
        return createMockResponse('partial-bytes', { status: 206 });
      }
      return createMockResponse('not-found', { status: 404 });
    });

    // Non-200 (206) response passes through without cache.put()
    const audio206 = await env.dispatchFetch('/audio/range.mp3', {
      headers: { Range: 'bytes=0-' },
    });
    expect(audio206.response.status).toBe(206);
    expect(await audio206.response.text()).toBe('partial-bytes');
    expect(env.putCalls).toEqual([]);
    expect(env.stores.get('hml-runtime-v6')?.has('/audio/range.mp3') ?? false).toBe(false);

    // Non-200 (404) response passes through without cache.put()
    const audio404 = await env.dispatchFetch('/audio/missing.mp3');
    expect(audio404.response.status).toBe(404);
    expect(env.putCalls).toEqual([]);

    // Offline on uncached audio returns Response.error()
    online = false;
    const offlineMiss = await env.dispatchFetch('/audio/uncached.ogg', {
      headers: { Range: 'bytes=0-' },
    });
    expect(env.MockResponse.error).toHaveBeenCalledTimes(1);
    expect(offlineMiss.response.type).toBe('error');
  });

  it('fetch runs network-first for navigate requests, updates cached /index.html on 200, and falls back offline', async () => {
    let online = true;
    let htmlVersion = 'v1-html';
    const env = createSwEnv(async (req) => {
      const key = normalizeKey(req);
      if (req.mode === 'navigate' || key === '/' || key === '/index.html') {
        if (!online) throw new Error('offline');
        return createMockResponse(htmlVersion, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return createMockResponse(`body:${key}`, { status: 200 });
    });

    // Online navigation updates cached /index.html
    htmlVersion = 'v2-fresh-html';
    const navOnline = await env.dispatchFetch('/graveyard', { mode: 'navigate' });
    await navOnline.waitAll();
    expect(navOnline.responded).toBe(true);
    expect(await navOnline.response.text()).toBe('v2-fresh-html');
    const cachedIndex = await (await env.caches.open('hml-v5')).match('/index.html');
    expect(await cachedIndex.text()).toBe('v2-fresh-html');

    // Offline navigation falls back to cached /index.html
    online = false;
    const navOffline = await env.dispatchFetch('/manor', { mode: 'navigate' });
    expect(navOffline.responded).toBe(true);
    expect(await navOffline.response.text()).toBe('v2-fresh-html');
  });

  it('fetch does not overwrite cached /index.html on non-HTML or non-basic navigations and does not fall back to /index.html for static assets', async () => {
    let online = true;
    const env = createSwEnv(async (req) => {
      if (!online) throw new Error('offline');
      const key = normalizeKey(req);
      if (key === '/manifest.webmanifest') {
        return createMockResponse('{"name":"Haunt Me Later"}', {
          status: 200,
          headers: { 'Content-Type': 'application/manifest+json' },
        });
      }
      if (key === '/api/data') {
        return createMockResponse('{"ok":true}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (key === '/opaque-route') {
        return createMockResponse('<html>opaque</html>', {
          status: 200,
          type: 'opaque',
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (key === '/redirected-route') {
        return createMockResponse('<html>redirected</html>', {
          status: 200,
          redirected: true,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (key === '/sw.js' || key === '/assets/index-BdLmxnhZ.js' || key === '/favicon.ico') {
        return createMockResponse('<html>unexpected</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (key === '/upper-ct') {
        return createMockResponse('<!doctype html><title>Updated</title>', {
          status: 200,
          headers: { 'Content-Type': 'TEXT/HTML; charset=UTF-8' },
        });
      }
      if (key === '/index.html' || key === '/') {
        return createMockResponse(SAMPLE_INDEX_HTML, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return createMockResponse(`body:${key}`, { status: 200 });
    });

    await env.dispatchExtendable('install');

    // Navigating to /manifest.webmanifest returns the manifest and preserves cached /index.html
    const manifestNav = await env.dispatchFetch('/manifest.webmanifest', { mode: 'navigate' });
    await manifestNav.waitAll();
    expect(manifestNav.responded).toBe(true);
    expect(await manifestNav.response.text()).toBe('{"name":"Haunt Me Later"}');
    let cachedIndex = await (await env.caches.open('hml-v5')).match('/index.html');
    expect(await cachedIndex.text()).toBe(SAMPLE_INDEX_HTML);

    // Navigating to non-HTML content-type, opaque, redirected, or static asset paths preserves /index.html
    for (const path of ['/api/data', '/opaque-route', '/redirected-route', '/sw.js', '/assets/index-BdLmxnhZ.js', '/favicon.ico']) {
      const res = await env.dispatchFetch(path, { mode: 'navigate' });
      await res.waitAll();
      expect(res.responded).toBe(true);
      cachedIndex = await (await env.caches.open('hml-v5')).match('/index.html');
      expect(await cachedIndex.text()).toBe(SAMPLE_INDEX_HTML);
    }

    // Case-insensitive TEXT/HTML with charset updates cached /index.html
    const validNav = await env.dispatchFetch('/upper-ct', { mode: 'navigate' });
    await validNav.waitAll();
    expect(validNav.responded).toBe(true);
    cachedIndex = await (await env.caches.open('hml-v5')).match('/index.html');
    expect(await cachedIndex.text()).toBe('<!doctype html><title>Updated</title>');

    // Offline navigation to a static asset returns Response.error() rather than /index.html
    online = false;
    const offlineManifest = await env.dispatchFetch('/manifest.webmanifest', { mode: 'navigate' });
    expect(offlineManifest.responded).toBe(true);
    expect(offlineManifest.response.type).toBe('error');

    // Offline navigation to / still returns the cached HTML app shell
    const offlineRoot = await env.dispatchFetch('/', { mode: 'navigate' });
    expect(offlineRoot.responded).toBe(true);
    expect(await offlineRoot.response.text()).toBe('<!doctype html><title>Updated</title>');
  });

  it('fetch ignores non-GET and cross-origin requests', async () => {
    const env = createSwEnv();
    const post = await env.dispatchFetch('/assets/index-BdLmxnhZ.js', { method: 'POST' });
    expect(post.responded).toBe(false);

    const font = await env.dispatchFetch('https://fonts.googleapis.com/css2?family=Creepster');
    expect(font.responded).toBe(false);
    expect(env.fetchFn).not.toHaveBeenCalled();
  });

  it('notificationclick focuses an existing same-origin window and posts hml-open-reminder, or opens /?open=<id>', async () => {
    const env = createSwEnv();
    const postMessage = vi.fn();
    const focus = vi.fn(async () => ({ url: `${ORIGIN}/`, postMessage }));
    env.windows.push({ url: `${ORIGIN}/manor`, focus, postMessage });

    const close1 = vi.fn();
    await env.dispatchExtendable('notificationclick', {
      notification: { close: close1, data: { id: 'rem-42' }, tag: 'rem-42' },
    });
    expect(close1).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({ type: 'hml-open-reminder', id: 'rem-42' });
    expect(env.self.clients.openWindow).not.toHaveBeenCalled();

    // When no existing window is open, open /?open=<id>
    env.windows.length = 0;
    const close2 = vi.fn();
    await env.dispatchExtendable('notificationclick', {
      notification: { close: close2, data: { id: 'rem 99' }, tag: 'rem 99' },
    });
    expect(close2).toHaveBeenCalledTimes(1);
    expect(env.self.clients.openWindow).toHaveBeenCalledWith('/?open=rem%2099');
  });

  it('netlify.toml sets immutable caching for /assets/* and preserves no-cache for /sw.js', () => {
    const netlify = readFileSync(resolve(ROOT, 'netlify.toml'), 'utf8');
    expect(netlify).toMatch(/for = "\/assets\/\*[\s\S]*?Cache-Control = "public, max-age=31536000, immutable"/);
    expect(netlify).toMatch(/for = "\/sw\.js"[\s\S]*?Cache-Control = "no-cache"/);
  });

  it('index.html does not load fonts from Google Fonts', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toContain('fonts.gstatic.com');
  });
});

describe('production dist/sw.js precache manifest', () => {
  let outDir = '';
  let builtSwCode = '';
  let emittedAssetPaths = [];

  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'hml-sw-build-'));
    await build({
      root: ROOT,
      configFile: resolve(ROOT, 'vite.config.js'),
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true },
    });
    builtSwCode = readFileSync(resolve(outDir, 'sw.js'), 'utf8');
    emittedAssetPaths = readdirSync(resolve(outDir, 'assets'))
      .map((name) => `/assets/${name}`)
      .sort();
  }, 30_000);

  afterAll(() => {
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  it('injects 100% of dist/assets/* into built sw.js without modifying public/sw.js or including /art/* or /audio/*', () => {
    const rawSource = readFileSync(SW_PATH, 'utf8');
    expect(rawSource).toContain('const PRECACHE_ASSETS = [];');

    const match = builtSwCode.match(/const PRECACHE_ASSETS = (\[[\s\S]*?\]);/);
    expect(match).not.toBeNull();
    const injectedAssets = JSON.parse(match[1]);

    expect(emittedAssetPaths.length).toBeGreaterThan(0);
    expect(injectedAssets).toEqual(emittedAssetPaths);
    expect(injectedAssets.some((p) => p.endsWith('.js'))).toBe(true);
    expect(injectedAssets.some((p) => p.endsWith('.css'))).toBe(true);
    expect(injectedAssets.some((p) => p.endsWith('.woff2'))).toBe(true);
    expect(injectedAssets.some((p) => p.startsWith('/art/'))).toBe(false);
    expect(injectedAssets.some((p) => p.startsWith('/audio/'))).toBe(false);
  });

  it('installs in one parallel cache.addAll call, fetches /index.html once, and caches / plus all shell and dist/assets/* entries', async () => {
    const builtIndexHtml = readFileSync(resolve(outDir, 'index.html'), 'utf8');
    const env = createSwEnv(
      async (req) => {
        const key = normalizeKey(req);
        if (key === '/index.html' || key === '/') {
          return createMockResponse(builtIndexHtml, { status: 200 });
        }
        return createMockResponse(`body:${key}`, { status: 200 });
      },
      { swCode: builtSwCode, filename: 'dist/sw.js' },
    );

    await env.dispatchExtendable('install');

    expect(env.addAllCalls).toHaveLength(1);
    const fetchedUrls = env.fetchFn.mock.calls.map(([req]) => normalizeKey(req));
    const rootHtmlFetches = fetchedUrls.filter((u) => u === '/' || u === '/index.html');
    expect(rootHtmlFetches).toEqual(['/index.html']);

    const cachedKeys = [...env.stores.get('hml-v5').keys()];
    expect(cachedKeys).toContain('/');
    expect(cachedKeys).toContain('/index.html');
    expect(cachedKeys).toContain('/manifest.webmanifest');
    expect(cachedKeys).toContain('/icon.svg');
    expect(cachedKeys).toContain('/icon-180.png');
    expect(cachedKeys).toContain('/icon-192.png');
    expect(cachedKeys).toContain('/icon-512.png');
    for (const assetPath of emittedAssetPaths) {
      expect(cachedKeys).toContain(assetPath);
    }
    expect(cachedKeys.some((k) => k.startsWith('/art/'))).toBe(false);
    expect(cachedKeys.some((k) => k.startsWith('/audio/'))).toBe(false);

    const rootEntry = await (await env.caches.open('hml-v5')).match('/');
    const indexEntry = await (await env.caches.open('hml-v5')).match('/index.html');
    expect(await rootEntry.text()).toBe(builtIndexHtml);
    expect(await indexEntry.text()).toBe(builtIndexHtml);
    expect(env.self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('prunes stale /assets/* entries from hml-v5 on activate while preserving active assets, shell entries, and runtime caches', async () => {
    const env = createSwEnv(undefined, { swCode: builtSwCode, filename: 'dist/sw.js' });
    await env.dispatchExtendable('install');

    const shellStore = env.stores.get('hml-v5');
    shellStore.set('/assets/stale-old-chunk-00000000.js', createMockResponse('stale-js'));
    shellStore.set('/assets/stale-old-style-00000000.css', createMockResponse('stale-css'));
    env.stores.set('hml-v4', new Map([['/index.html', createMockResponse('old')]]));
    env.stores.set('hml-runtime-v5', new Map([['/audio/ambience.ogg', createMockResponse('old-audio')]]));
    env.stores.set('hml-runtime-v6', new Map([['/art/manor.jpg', createMockResponse('img')]]));
    env.stores.set('other-app-v1', new Map([['/other', createMockResponse('keep')]]));

    await env.dispatchExtendable('activate');

    expect(await env.caches.keys()).toEqual(['hml-v5', 'hml-runtime-v6', 'other-app-v1']);
    expect(shellStore.has('/assets/stale-old-chunk-00000000.js')).toBe(false);
    expect(shellStore.has('/assets/stale-old-style-00000000.css')).toBe(false);
    expect(shellStore.has('/')).toBe(true);
    expect(shellStore.has('/index.html')).toBe(true);
    for (const assetPath of emittedAssetPaths) {
      expect(shellStore.has(assetPath)).toBe(true);
    }
    expect(env.stores.get('hml-runtime-v6').has('/art/manor.jpg')).toBe(true);
    expect(env.self.clients.claim).toHaveBeenCalledTimes(1);
  });

  it('src/main.js does not schedule speculative boot chunk prefetching', () => {
    const mainSource = readFileSync(resolve(ROOT, 'src/main.js'), 'utf8');
    expect(mainSource).not.toContain('scheduleChunkPrefetch');
  });
});
