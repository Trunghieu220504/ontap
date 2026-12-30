const CACHE = 'ontracnghiem-v5';
const ASSETS = [
    './', './index.html', './css/style.css', './js/app.js', './js/study.js',
    './js/study-ui.js', './js/quiz.js', './js/storage.js', './js/timer.js',
    './js/history.js', './js/subject-access.js', './js/vendor/lucide.min.js', './manifest.webmanifest',
    './icons/icon-192.png', './icons/icon-512.png', './data/subjects.json',
    './data/csdl.json', './data/qlda.json', './data/khqlqt.json', './data/ai.encrypted.json', './data/maychu.json'
];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
        ASSETS.map(asset => new Request(asset, { cache: 'reload' }))
    )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ontracnghiem-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
    if (!request.url.startsWith(self.registration.scope)) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        try {
            const response = await fetch(request, { cache: 'no-cache' });
            if (response.ok) await cache.put(request, response.clone());
            return response;
        } catch {
            const cached = await cache.match(request);
            if (cached) return cached;
            if (request.mode === 'navigate') return cache.match('./index.html');
            return Response.error();
        }
    })());
});
