/* Service worker PWA: aset UI disimpan untuk offline; saat online selalu ambil versi terbaru. API tidak di-cache. */
const CACHE = 'pscorp-ui-__VERSION__';
const ASSETS = ['./', 'index.html', 'privacy.html', 'css/app.css', 'js/config.js', 'js/logic.js', 'js/icons.js', 'js/core.js', 'js/pick.js', 'js/forms.js', 'js/files-plus.js', 'js/loc.js', 'js/offline.js', 'js/pages-shop.js', 'js/pages-track.js', 'js/pages-support.js', 'js/pages-admin.js', 'js/pages-info.js', 'js/qr.js', 'js/pages-leave.js', 'js/pages-inv.js', 'js/pages-event.js', 'js/pages-keu.js', 'js/pages-tagihan.js', 'js/pages-dana.js', 'js/pages-clean.js', 'js/pages-kreatif.js', 'js/pages-dk.js', 'js/pages-chat.js', 'js/motion.js', 'boni/index.html', 'js/main.js', 'js/app-extra.js', 'manifest.webmanifest', 'img/icon-192.png', 'img/icon-512.png', 'img/logo.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// Utamakan jaringan (selalu versi terbaru saat online); cache hanya cadangan saat offline.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
