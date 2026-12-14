// Service worker: keeps the app itself available offline. Online, the newest files are always used.
// Data from the Sheet (script.google.com) is never cached here.
// Raise VERSION whenever app files change, so phones pick up the new version.
const VERSION = 'ajyal-v23';
const SHELL = [
  './',
  'index.html',
  'app.css',
  'manifest.json',
  'js/app.js',
  'js/api.js',
  'js/logic.js',
  'js/strings.js',
  'js/scanner.js',
  'js/receipt.js',
  'js/morph.js',
  'js/feel.js',
  'img/logo-white.png',
  'icons/favicon-64.png',
  'img/mark-white.png',
  'img/logo-color.png',
  'img/mark-color.png',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Same-site files: show the cached copy at once, refresh it in the background.
// Google Fonts: cache after first use. Everything else (the Sheet API, sign-in): straight to the network.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameSite = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameSite && !fonts) return;
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      // The app's own files: newest from the network when it answers quickly (so a change shows on the
      // next open), otherwise the saved copy at once, so a weak signal never keeps the app from opening.
      // A slow answer still lands in the saved copy for next time. Fonts never change: saved copy first.
      if (sameSite) {
        const cached = await cache.match(req, { ignoreSearch: true });
        const fresh = fetch(req, { cache: 'no-cache' }).then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        });
        if (!cached) return fresh;
        const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 1800));
        try {
          const res = await Promise.race([fresh, timeout]);
          if (res && res.ok) return res;
        } catch (err) { /* offline */ }
        fresh.catch(() => {});
        return cached;
      }
      const cached = await cache.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    })
  );
});
