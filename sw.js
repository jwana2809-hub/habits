// Service Worker: Die App startet sofort und ohne Internet.
// Seite, Icons und Manifest kommen aus dem Speicher. Im Hintergrund wird nachgesehen, ob es etwas
// Neues gibt. Die App fragt danach und meldet sich dann mit „Neue Version ist da“.
const CACHE = 'habits-v3';
const PAGE = './index.html';
const FILES = [
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/splash-1206x2622.png',
];
const ROOT = new URL('./', self.location).pathname;
const isApp = url => url.pathname === ROOT || url.pathname === `${ROOT}index.html`;
const store = () => caches.open(CACHE);
const buildOf = html => (html.match(/<meta name="build" content="([^"]+)"/) || [])[1];

// Holt die Seite vom Server und legt sie ab, wenn sie sich geändert hat.
// Gespeichert wird nur eine echte Habits-Seite, keine Fehlerseite und keine WLAN-Anmeldung.
async function load(first) {
  let html = '';
  try {
    const res = await fetch(PAGE, { cache: first ? 'reload' : 'no-cache', credentials: 'same-origin' });
    if (res.ok) html = await res.text();
  } catch (e) { /* offline */ }
  if (!buildOf(html)) { if (first) throw new Error('Seite nicht erreichbar'); return; }
  const cache = await store(), old = await cache.match(PAGE);
  if (old && await old.text() === html) return;
  // Als neue Antwort ablegen: Safari lehnt umgeleitete Antworten für Seitenaufrufe ab.
  await cache.put(PAGE, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
}
let busy = null;
const refresh = () => busy ??= load().finally(() => { busy = null; });

self.addEventListener('install', e => e.waitUntil((async () => {
  await load(true);
  // Fehlt ein Bild auf dem Server, läuft die App trotzdem offline.
  const cache = await store();
  await Promise.allSettled(FILES.map(u => cache.add(new Request(u, { cache: 'reload' }))));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  // Nur eigene alte Speicher löschen: Unter derselben Adresse können noch andere Seiten liegen.
  for (const k of await caches.keys()) if (k.startsWith('habits-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// Die App fragt „check“ und bekommt die Kennung der neuesten gespeicherten Version zurück.
self.addEventListener('message', e => {
  if (e.data !== 'check') return;
  e.waitUntil((async () => {
    await refresh();
    const page = await (await store()).match(PAGE);
    if (page) e.source?.postMessage({ t: 'build', id: buildOf(await page.text()) });
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' && isApp(url)) {
    const hit = store().then(c => c.match(PAGE));
    e.respondWith(hit.then(page => page || fetch(req)));
    e.waitUntil(hit.then(refresh));
    return;
  }
  // Alles andere: aus dem Speicher und nebenbei auffrischen, sonst aus dem Netz.
  const net = async () => {
    const res = await fetch(req.mode === 'navigate' ? req : new Request(req, { cache: 'no-cache' }));
    if (res.ok && !res.redirected && res.type === 'basic') { const copy = res.clone(); await (await store()).put(req, copy); }
    return res;
  };
  const hit = store().then(c => c.match(req)), fresh = hit.then(old => { const n = net(); if (!old) return n; e.waitUntil(n.catch(() => {})); return old; });
  e.respondWith(fresh);
});
