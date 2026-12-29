/* Lexi service worker.
   Имя версии кэша и список файлов для precache подставляет сборка (vite.config.ts):
   в precache попадают оболочка, иконки и все хешированные ассеты (JS, CSS, шрифты). */
const VERSION = 'lexi-ab5d303ebe';
const PRECACHE = ["/","/index.html","/manifest.webmanifest","/favicon.svg","/icons/icon-192.png","/icons/icon-512.png","/icons/maskable-512.png","/icons/apple-touch-icon.png","/assets/basics-COP6q3kw.js","/assets/body-BXD2ew85.js","/assets/city-Zd-KJHlp.js","/assets/emotions-CORIZ9rr.js","/assets/food-Dv6pOAiz.js","/assets/fraunces-latin-wght-normal-DRXgLVFf.woff2","/assets/home-C4KQdOPD.js","/assets/index-ht8CbElc.js","/assets/nature-DPNourX_.js","/assets/onest-cyrillic-wght-normal-B1unPqxC.woff2","/assets/onest-latin-ext-wght-normal-CsKv2t6p.woff2","/assets/onest-latin-wght-normal-NAtTzReS.woff2","/assets/people-3xBKAmmj.js","/assets/style-C97YPjMJ.css","/assets/tech-D9htvSbk.js","/assets/time-DvJdm7eQ.js","/assets/travel-YnZPwq2S.js","/assets/work-CKNHDukg.js"];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== VERSION && (key.startsWith('lexi-') || key === 'lexi-v1'))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function cached(request) {
  const cache = await caches.open(VERSION);
  // ignoreVary: статические серверы нередко добавляют Vary: Origin к ассетам,
  // из-за чего запрос модульного скрипта (с Origin) не совпал бы с кэшем.
  return cache.match(request, { ignoreVary: true });
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    // Кэшируем только успешный ответ своего origin — не 404/500 и не captive portal.
    if (response && response.ok && response.type === 'basic') {
      const copy = response.clone();
      const cache = await caches.open(VERSION);
      cache.put('/index.html', copy).catch(() => undefined);
    }
    return response;
  } catch {
    const cache = await caches.open(VERSION);
    const hit = (await cache.match('/index.html', { ignoreVary: true })) || (await cache.match('/', { ignoreVary: true }));
    if (hit) return hit;
    return new Response(
      '<!doctype html><html lang="ru"><meta charset="utf-8"><title>Lexi</title><body style="font-family:sans-serif;padding:24px"><h1>Нет сети</h1><p>Открой Lexi онлайн хотя бы один раз — после этого приложение работает офлайн.</p></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Навигация: сеть → кэш оболочки.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // Хешированные ассеты неизменяемы: cache-first с дозаписью.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      cached(request).then((hit) => {
        if (hit) return hit;
        return fetch(request).then(async (response) => {
          if (response && response.ok) {
            const cache = await caches.open(VERSION);
            cache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        });
      }),
    );
    return;
  }

  // Оболочка (манифест, иконки, favicon): stale-while-revalidate.
  event.respondWith(
    cached(request).then((hit) => {
      const refresh = fetch(request)
        .then(async (response) => {
          if (response && response.ok) {
            const cache = await caches.open(VERSION);
            await cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => undefined);
      if (hit) {
        event.waitUntil(refresh);
        return hit;
      }
      return refresh.then((response) => response || new Response('', { status: 504, statusText: 'Offline' }));
    }),
  );
});
