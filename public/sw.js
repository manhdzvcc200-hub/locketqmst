const CACHE_PREFIX = 'luma-static-';
const CACHE_NAME = 'luma-static-build-006a4a473feb72ac';
const CORE_ASSETS = ['/scrollbars.css', '/design-system.css', '/luxury.css', '/vip.css', '/activity.css', '/sharing.js', '/memory-zip.js', '/daily-features.js', '/daily-features.css', '/', '/app.js', '/avatar-image.js', '/locket-image.js', '/components/StreakView.js', '/components/StreakView.css', '/utils/streakCalculator.js', '/gold-badges.js', '/gold-badges.css', '/camera-zoom.js', '/camera-preview.js', '/camera-zoom.css', '/styles.css', '/design.css', '/reference.css', '/bento.css', '/bento-pages.css', '/camera-layout.css', '/capture-welcome.css', '/capture-light.js', '/capture-light.css', '/mobile.css', '/membership.js', '/membership-access.js', '/membership.css', '/account.js', '/account.css', '/components-polish.css', '/icon.svg', '/favicon.ico', '/icon.png', '/icon-512.png', '/apple-touch-icon.png', '/brand-logo.png', '/brand-logo-192.png', '/brand-logo-180.png', '/brand-logo-64.png', '/studio-scene.svg', '/settings.js', '/settings.css', '/manifest.webmanifest', '/studio.js', '/studio.css', '/caption-studio.css', '/caption-library.js', '/caption-tools.js', '/photobooth.js', '/booth-library.js', '/frame-favorites.js', '/frame-favorites.css', '/photobooth.css', '/photobooth-workspace.css', '/booth-workspace.js', '/social.js', '/social.css', '/camera-recorder.js', '/video-studio.js', '/video-studio.css'];
const STATIC_PATHS = new Set([...CORE_ASSETS, '/index.html']);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // A new worker version refreshes the static allowlist once, bypassing the
    // browser HTTP cache so updated same-path files enter the new cache.
    await Promise.all(CORE_ASSETS.map(async path => {
      const response = await fetch(new Request(path, { cache: 'reload' }));
      if (!response.ok || response.type !== 'basic') throw new Error(`Không tải được giao diện tĩnh: ${path}`);
      await cache.put(path, response);
    }));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// An explicit public-asset allowlist keeps API responses, media and account data
// out of Cache Storage. Static assets are served from the versioned cache. HTML
// remains network-first so a deployment can update the page immediately.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search || !STATIC_PATHS.has(url.pathname)) return;
  event.respondWith((async () => {
    let cache;
    try { cache = await caches.open(CACHE_NAME); } catch { /* Network remains usable if cache is unavailable. */ }
    const html = url.pathname === '/' || url.pathname === '/index.html';
    if (!html) {
      try { const cached = await cache?.match(request); if (cached) return cached; }
      catch { /* Fall back to the network if Cache Storage is unavailable. */ }
    }
    try {
      const response = await fetch(request);
      if (cache && response.ok && response.type === 'basic') {
        try { await cache.put(request, response.clone()); } catch { /* Quota cannot turn a network success into failure. */ }
      }
      return response;
    } catch {
      let cached;
      try { cached = await cache?.match(request); } catch { /* Return an honest unavailable response below. */ }
      if (cached) return cached;
      return new Response('Giao diện này chưa có trong bộ nhớ. Hãy mở lại khi máy chủ Luma đang chạy.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  })());
});
