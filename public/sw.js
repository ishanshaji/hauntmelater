const SHELL_CACHE = 'hml-v5';
const RUNTIME_CACHE = 'hml-runtime-v5';
const ACTIVE_CACHES = new Set([SHELL_CACHE, RUNTIME_CACHE]);
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/icon.svg',
  '/icon-180.png', '/icon-192.png', '/icon-512.png',
];
const PRECACHE_ASSETS = [];

function isRuntimeAsset(pathname) {
  return (
    pathname.startsWith('/art/') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/icon.svg' ||
    pathname === '/icon-180.png' ||
    pathname === '/icon-192.png' ||
    pathname === '/icon-512.png'
  );
}

async function buildRangeResponse(fullRes, rangeHeader) {
  const buf = await fullRes.arrayBuffer();
  const total = buf.byteLength;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0 || total === 0) {
      return new Response(null, {
        status: 416,
        statusText: 'Range Not Satisfiable',
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  }

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= total || end < start) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  const slice = buf.slice(start, end + 1);
  const headers = {
    'Content-Range': `bytes ${start}-${end}/${total}`,
    'Content-Length': String(slice.byteLength),
    'Accept-Ranges': 'bytes',
  };
  const contentType = fullRes.headers?.get?.('content-type');
  if (contentType) {
    headers['Content-Type'] = contentType;
  }
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}

async function handleAudioRequest(request, url) {
  const runtimeCache = await caches.open(RUNTIME_CACHE);
  let fullRes = await runtimeCache.match(url.pathname, { ignoreVary: true });
  if (!fullRes) {
    try {
      const networkRes = await fetch(url.href);
      if (networkRes.status !== 200) {
        return networkRes;
      }
      await runtimeCache.put(url.pathname, networkRes.clone()).catch(() => {});
      fullRes = networkRes;
    } catch {
      return Response.error();
    }
  }
  const rangeHeader = request.headers?.get?.('range');
  if (rangeHeader) {
    return buildRangeResponse(fullRes, rangeHeader);
  }
  return fullRes;
}

function isHtmlNavigationPath(pathname) {
  if (
    isRuntimeAsset(pathname) ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/audio/') ||
    pathname === '/sw.js'
  ) {
    return false;
  }
  const lastSegment = pathname.split('/').pop() || '';
  if (lastSegment.includes('.')) {
    return /\.(?:html?)$/i.test(lastSegment);
  }
  return true;
}

function isCacheableHtmlResponse(res) {
  if (res.status !== 200 || res.type !== 'basic' || res.redirected) {
    return false;
  }
  const contentType = (res.headers?.get('content-type') || '').trim().toLowerCase();
  return /^text\/html(?:\s*;|$)/.test(contentType);
}

async function cacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  if (PRECACHE_ASSETS.length > 0) {
    const urls = [
      ...new Set([
        ...SHELL.filter((url) => url !== '/'),
        ...PRECACHE_ASSETS,
      ]),
    ];
    await cache.addAll(urls);
    const indexRes = await cache.match('/index.html');
    if (indexRes) {
      await cache.put('/', indexRes.clone());
    }
    await self.skipWaiting();
    return;
  }
  await cache.addAll(SHELL);
  const index = await cache.match('/index.html');
  const html = await index.text();
  // Vite fingerprints the entry script and stylesheet on every production build.
  const bundles = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(([, url]) => url);
  await cache.addAll(bundles);
  // Precache fingerprinted WOFF2 font assets referenced by bundled stylesheets.
  const fontUrls = new Set();
  for (const bundle of bundles) {
    if (!bundle.endsWith('.css')) continue;
    const cssRes = await cache.match(bundle);
    if (!cssRes) continue;
    const css = await cssRes.text();
    for (const [, url] of css.matchAll(/url\(["']?(\/assets\/[^"')?#]+\.woff2)["']?\)/g)) {
      fontUrls.add(url);
    }
  }
  if (fontUrls.size > 0) {
    await cache.addAll([...fontUrls]);
  }
  await self.skipWaiting();
}

async function pruneStaleAssets() {
  if (PRECACHE_ASSETS.length === 0) return;
  const validAssets = new Set(PRECACHE_ASSETS);
  const cache = await caches.open(SHELL_CACHE);
  const requests = await cache.keys();
  await Promise.all(
    requests
      .filter((req) => {
        const rawUrl = typeof req === 'string' ? req : req.url;
        const { pathname } = new URL(rawUrl, self.location.origin);
        return pathname.startsWith('/assets/') && !validAssets.has(pathname);
      })
      .map((req) => cache.delete(req))
  );
}

self.addEventListener('install', (e) => {
  e.waitUntil(cacheShell());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('hml-') && !ACTIVE_CACHES.has(key)).map((key) => caches.delete(key))))
    .then(() => pruneStaleAssets())
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  if (e.request.mode === 'navigate') {
    const isHtmlRoute = isHtmlNavigationPath(url.pathname);
    const responsePromise = fetch(e.request).then((res) => {
      if (isHtmlRoute && isCacheableHtmlResponse(res)) {
        const copy = res.clone();
        return caches.open(SHELL_CACHE)
          .then((cache) => cache.put('/index.html', copy))
          .catch(() => {})
          .then(() => res);
      }
      return res;
    });
    e.respondWith(
      responsePromise.catch(async () => {
        if (!isHtmlRoute) {
          return Response.error();
        }
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match('/index.html')) ?? Response.error();
      })
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(e.request, { ignoreVary: true });
        if (cached) return cached;
        try {
          const res = await fetch(e.request);
          if (res.ok && res.status !== 206) {
            await cache.put(e.request, res.clone()).catch(() => {});
          }
          return res;
        } catch {
          return Response.error();
        }
      })
    );
    return;
  }

  if (url.pathname.startsWith('/audio/')) {
    e.respondWith(handleAudioRequest(e.request, url));
    return;
  }

  if (isRuntimeAsset(url.pathname)) {
    const revalidate = fetch(e.request).then(async (res) => {
      if (res.ok && res.status !== 206) {
        const copy = res.clone();
        const runtimeCache = await caches.open(RUNTIME_CACHE);
        await runtimeCache.put(e.request, copy).catch(() => {});
      }
      return res;
    });
    e.waitUntil(revalidate.catch(() => {}));
    e.respondWith(
      (async () => {
        const runtimeCache = await caches.open(RUNTIME_CACHE);
        const cached = (await runtimeCache.match(e.request, { ignoreVary: true }))
          ?? (await (await caches.open(SHELL_CACHE)).match(e.request, { ignoreVary: true }));
        if (cached) return cached;
        try {
          return await revalidate;
        } catch {
          return Response.error();
        }
      })()
    );
  }
});
// Selecting a reminder notification focuses the app (or opens it) and asks it to open that reminder.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data?.id ?? e.notification.tag;
  e.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = windows.find((c) => new URL(c.url).origin === self.location.origin);
    if (client) {
      const focused = await client.focus().catch(() => client);
      (focused ?? client).postMessage({ type: 'hml-open-reminder', id });
      return;
    }
    await self.clients.openWindow(id ? `/?open=${encodeURIComponent(id)}` : '/');
  })());
});
