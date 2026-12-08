// 오프라인에서도 열리게: 먼저 네트워크(최신 계획), 안 되면 저장본.
const CACHE = 'nj-planner-7';
const FILES = ['./', './index.html', './app.css?v=7', './app.js?v=7', './plan-data.js?v=7', './manifest.webmanifest',
  './fonts/NanumBarunpen-Regular.woff', './fonts/NanumBarunpen-Bold.woff', './icons/apple-touch-icon.png', './icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: false }).then(r => r || caches.match('./index.html'))));
});
