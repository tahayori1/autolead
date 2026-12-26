// Offline-First PWA Service Worker for AutoLead
// Caches app shell & static assets for offline boot, plus network-first caching for safe GET API requests.

const STATIC_CACHE = 'autolead-static-v2';
const API_CACHE = 'autolead-api-v3';
const IMAGE_CACHE = 'autolead-images-v2';

const APP_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/vite.svg',
  '/runtime-config.js',
  '/jalali-moment.browser.js',
];

const BYPASS_API_PATTERNS = [
  '/auth/',
  '/login',
  '/password-reset-requests',
  '/api/health',
  '/api/crm/status',
  '/api/crm/heartbeat',
  '/api/proxy-ai-chat',
  '/api/divar/',
  '/api/prices/sync-sources',
  '/api/bama/',
  '/settings',
];

const STATIC_EXTENSIONS = [
  '.js',
  '.mjs',
  '.css',
  '.woff2',
  '.woff',
  '.ttf',
  '.otf',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.json',
];

const isBypassedApiUrl = (urlStr) => {
  const lower = String(urlStr || '').toLowerCase();
  return BYPASS_API_PATTERNS.some((pattern) => lower.includes(pattern));
};

const isApiRequest = (url) => {
  const path = url.pathname.toLowerCase();
  if (path.startsWith('/api/')) return true;
  if (url.hostname.toLowerCase().includes('hoseinikhodro.com')) return true;
  return false;
};

const isStaticAssetRequest = (url) => {
  const path = url.pathname.toLowerCase();
  if (path === '/runtime-config.js' || path === '/service-worker.js') return false;
  if (path.startsWith('/assets/')) return true;
  return STATIC_EXTENSIONS.some((ext) => path.endsWith(ext));
};

const isImageRequest = (request, url) => {
  if (request.destination === 'image') return true;
  const path = url.pathname.toLowerCase();
  return ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg'].some((ext) => path.endsWith(ext));
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.allSettled(
          APP_SHELL_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([STATIC_CACHE, API_CACHE, IMAGE_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => !validCaches.has(name))
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'CLEAR_API_CACHE') {
    event.waitUntil(caches.delete(API_CACHE));
  } else if (data.type === 'CLEAR_IMAGE_CACHE') {
    event.waitUntil(caches.delete(IMAGE_CACHE));
  } else if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

const tagCachedResponse = (cachedResponse) => {
  try {
    const headers = new Headers(cachedResponse.headers);
    headers.set('X-AutoLead-Cache', 'HIT');
    headers.set('X-AutoLead-Cache-Source', 'SW');
    return new Response(cachedResponse.body, {
      status: cachedResponse.status,
      statusText: cachedResponse.statusText,
      headers,
    });
  } catch {
    return cachedResponse;
  }
};

const networkFirstWithCacheFallback = async (request, cacheName, fallbackUrl, tagHit = false) => {
  try {
    const networkResp = await fetch(request);
    if (networkResp && networkResp.ok && networkResp.status === 200 && networkResp.type !== 'opaque') {
      const contentType = (networkResp.headers.get('content-type') || '').toLowerCase();
      const shouldCache =
        cacheName !== API_CACHE ||
        (contentType.includes('application/json') && !contentType.includes('text/html'));
      if (shouldCache) {
        const cache = await caches.open(cacheName);
        cache.put(request, networkResp.clone()).catch(() => {});
      }
      return networkResp;
    }
    // On gateway/unavailable errors, fall back to cached copy if available
    if (tagHit && networkResp && [502, 503, 504].includes(networkResp.status)) {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(request);
      if (cached) return tagCachedResponse(cached);
    }
    return networkResp;
  } catch (err) {
    const cache = await caches.open(cacheName);
    const cached = (await cache.match(request)) || (fallbackUrl ? await cache.match(fallbackUrl) : undefined);
    if (cached) {
      return tagHit ? tagCachedResponse(cached) : cached;
    }
    throw err;
  }
};

const cacheFirstWithNetworkFill = async (request, cacheName, allowOpaque = false) => {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const canStore = (resp) =>
    Boolean(resp && ((resp.ok && resp.status === 200) || (allowOpaque && resp.type === 'opaque')));

  if (cached) {
    // Refresh in background so cached assets and catalog photos stay fresh
    fetch(request)
      .then((resp) => {
        if (canStore(resp)) {
          cache.put(request, resp.clone()).catch(() => {});
        }
      })
      .catch(() => {});
    return cached;
  }

  const networkResp = await fetch(request);
  if (canStore(networkResp)) {
    cache.put(request, networkResp.clone()).catch(() => {});
  }
  return networkResp;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never cache service worker itself
  if (url.pathname === '/service-worker.js') return;

  // 1. SPA navigation requests: network-first, fallback to cached index.html for offline launch
  if (request.mode === 'navigate') {
    event.respondWith(
      networkFirstWithCacheFallback(request, STATIC_CACHE, '/index.html')
    );
    return;
  }

  // 2. Runtime config: network-first so server env changes apply immediately, fallback to cache offline
  if (url.origin === self.location.origin && url.pathname === '/runtime-config.js') {
    event.respondWith(
      networkFirstWithCacheFallback(request, STATIC_CACHE, '/runtime-config.js')
    );
    return;
  }

  // 3. API requests: never cache auth/sensitive/realtime endpoints; cache safe GETs network-first
  if (isApiRequest(url)) {
    if (isBypassedApiUrl(request.url)) return;
    event.respondWith(
      networkFirstWithCacheFallback(request, API_CACHE, null, true)
    );
    return;
  }

  // 4. Images (including cross-origin car catalog photos): cache-first with opaque support
  if (isImageRequest(request, url)) {
    event.respondWith(
      cacheFirstWithNetworkFill(request, IMAGE_CACHE, true)
    );
    return;
  }

  // 5. Same-origin static assets (JS, CSS, fonts): cache-first for fast offline loading
  if (url.origin === self.location.origin && isStaticAssetRequest(url)) {
    event.respondWith(
      cacheFirstWithNetworkFill(request, STATIC_CACHE, false)
    );
    return;
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      if (clientList.length > 0) {
        let client = clientList[0];
        for (let i = 0; i < clientList.length; i++) {
          if (clientList[i].focused) {
            client = clientList[i];
          }
        }
        return client.focus();
      }
      return clients.openWindow('/');
    })
  );
});