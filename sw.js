// Service worker: precache the app shell so the page (QR generator and
// calculators included) works offline after the first visit.
//
// Paths are relative to this file, so it works both on localhost and under
// the /Build-PhonePe-Website-Web-Development/ sub-path on GitHub Pages.
//
// Bump VERSION whenever any file in SHELL changes, otherwise returning
// visitors keep the old copy until the cache is cleared.

const VERSION = 'v3.0.0';
const CACHE = `pp-clone-${VERSION}`;

const SHELL = [
  './',
  './index.html',
  './css/base.css',
  './css/sections.css',
  './js/app.js',
  './js/qr.js',
  './js/upi.js',
  './js/finance.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== location.origin) return; // let the browser handle anything external

  // Pages: try the network first so edits show up, fall back to the cache.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  // Static files: cache first, then network (and remember the result).
  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ||
        fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request, copy));
          }
          return res;
        }),
    ),
  );
});
