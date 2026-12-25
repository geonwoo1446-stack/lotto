// 한 번 열어 본 뒤에는 인터넷이 없어도 앱이 바로 열리게 한다.
// 배포할 때 GitHub Actions가 __VERSION__을 파일 내용에서 만든 값으로 바꾼다. 내용이 바뀌면 새 버전으로 통째로 교체된다.
const VERSION = '__VERSION__';
const SHELL = `lotto-shell-${VERSION}`;
const DATA = 'lotto-data';
const DATA_URL = './lotto_data.json';
const FILES = [
  './', './css/style.css', './manifest.json',
  './js/app.js', './js/core.js', './js/data.js', './js/analysis.js', './js/store.js', './js/worker.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    const data = await caches.open(DATA);
    if (!(await data.match(DATA_URL))) await data.add(new Request(DATA_URL, { cache: 'reload' }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('lotto-shell-') && name !== SHELL) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate-now') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  if (url.pathname.endsWith('/lotto_data.json')) {
    // ?latest가 붙으면 인터넷에서 새로 받아 보관하고, 아니면 보관해 둔 것을 바로 준다.
    event.respondWith((async () => {
      const cache = await caches.open(DATA);
      if (!url.searchParams.has('latest')) {
        const kept = await cache.match(DATA_URL);
        if (kept) return kept;
      }
      const fresh = await fetch(request);
      if (fresh.ok) await cache.put(DATA_URL, fresh.clone());
      return fresh;
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const kept = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
    return kept || fetch(request);
  })());
});
