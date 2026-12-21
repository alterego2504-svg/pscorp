/* Service worker PWA: aset UI disimpan lokal (cache-first), API selalu ke jaringan. */
const CACHE = 'pscorp-ui-__VERSION__';
const ASSETS = ['./', 'index.html', 'css/app.css', 'js/config.js', 'js/logic.js', 'js/core.js', 'js/forms.js', 'js/pages-shop.js', 'js/pages-track.js',
  'js/pages-support.js', 'js/pages-admin.js', 'js/main.js', 'manifest.webmanifest', 'img/icon-192.png', 'img/icon-512.png', 'img/logo.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
