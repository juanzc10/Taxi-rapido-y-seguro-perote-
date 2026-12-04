// Service worker de Taxi Seguro Perote.
// - HTML (navegación): primero internet (siempre la versión nueva); sin señal, la copia guardada.
// - Archivos propios (JS, iconos...): también primero internet, para que una actualización llegue de una sola vez; sin señal, el caché.
// - Librerías con versión fija (Leaflet en unpkg, SDK de Firebase en gstatic): primero el caché.
// - Nunca se guardan: rutas (OSRM), búsquedas (Photon/Nominatim), Firestore/Auth ni la central.
// Al publicar cambios importantes, sube VERSION para que se borre el caché anterior.
const VERSION = 'v10';
const CACHE = `taxiperote-${VERSION}`;
const CACHE_LIBS = `taxiperote-libs-${VERSION}`;
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './firebase-config.js',
  './firebase-lib.js',
  './actualizar.js'
];
const SIN_CACHE = ['central.html'];        // páginas propias que nunca se guardan
const LIBS = ['unpkg.com'];                // CDN con la versión fija en la URL
const GSTATIC_FIREBASE = '/firebasejs/';   // www.gstatic.com/firebasejs/<versión>/...

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  const vigentes = [CACHE, CACHE_LIBS];
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('taxiperote') && !vigentes.includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function guardar(nombre, req, res) {
  if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
    const copia = res.clone();
    caches.open(nombre).then(c => c.put(req, copia)).catch(() => {});
  }
  return res;
}

function redPrimero(e, esPagina) {
  const r = e.request;
  return fetch(r).then(res => guardar(CACHE, r, res))
    .catch(() => caches.match(r, { ignoreSearch: true })
      .then(m => m || (esPagina ? caches.match('./index.html') : null))
      .then(m => m || (esPagina
        ? new Response('<h1>Sin conexión</h1><p>Revisa tu internet e intenta de nuevo.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
        : new Response('', { status: 503 }))));
}

function cacheYActualiza(e, nombre) {
  const r = e.request;
  return caches.match(r).then(m => {
    const red = fetch(r).then(res => guardar(nombre, r, res));
    if (m) { e.waitUntil(red.catch(() => {})); return m; }
    return red;
  });
}

function cachePrimero(e, nombre) {
  const r = e.request;
  return caches.match(r).then(m => m || fetch(r).then(res => guardar(nombre, r, res)));
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return;

  if (u.origin === location.origin) {
    if (SIN_CACHE.some(p => u.pathname.endsWith(p))) return;   // la central siempre va directo a internet
    if (r.mode === 'navigate' || (r.headers.get('accept') || '').includes('text/html')) {
      e.respondWith(redPrimero(e, true));
    } else {
      e.respondWith(redPrimero(e, false));
    }
    return;
  }

  // Librerías externas con versión fija: primero el caché.
  if (LIBS.includes(u.hostname) || (u.hostname === 'www.gstatic.com' && u.pathname.startsWith(GSTATIC_FIREBASE))) {
    e.respondWith(cachePrimero(e, CACHE_LIBS));
  }
  // Todo lo demás (mosaicos del mapa, OSRM, Photon, Nominatim, Firestore, Auth...) va directo a internet.
});
