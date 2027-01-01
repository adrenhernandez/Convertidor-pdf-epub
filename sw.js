// Permite abrir la aplicación sin internet. Con internet siempre usa la versión más nueva.
const C = 'app-v1', F = ['./', 'lib.css', 'lib.js', 'conv.js', 'pdf.min.js', 'pdf.worker.min.js', 'jszip.min.js', 'manifest.webmanifest', 'icono-192.png'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F))); });
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('app-') && x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(e.request, k))); } return r; }).catch(async () => await caches.match(e.request, {ignoreSearch: true}) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
