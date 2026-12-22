const C = 'aubloc-10', CORE = ['./', 'style.css', 'app.js', 'api.js', 'charte.js', 'capture.js', 'engine.js', 'demo.js', 'demo-api.js', 'vendor/leaflet.js', 'vendor/leaflet.css', 'fonts/b612-400.woff2', 'fonts/b612-700.woff2', 'fonts/b612mono-700.woff2', 'icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(CORE))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(u.pathname, k)); } return r; }).catch(() => caches.match(u.pathname).then(r => r || caches.match('./'))));
});
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch {} e.waitUntil(self.registration.showNotification(d.title || 'AuBloc', { body: d.body || '', tag: d.tag, icon: 'icons/icon-192.png', badge: 'icons/badge.png', data: { id: d.id }, vibrate: d.hot ? [400, 120, 400, 120, 400] : [120, 60, 120], requireInteraction: !!d.hot })); });
self.addEventListener('notificationclick', e => { e.notification.close(); const id = e.notification.data?.id; e.waitUntil(clients.matchAll({ type: 'window' }).then(l => { if (l[0]) { l[0].postMessage({ id }); return l[0].focus(); } return clients.openWindow('./' + (id ? '?vol=' + id : '')); })); });
