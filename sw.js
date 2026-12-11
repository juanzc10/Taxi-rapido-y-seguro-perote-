// Service worker de Taxi Seguro Perote.
// - HTML (navegación): primero internet (siempre la versión nueva). Si la red tarda más de
//   ESPERA_RED o no hay señal, se muestra la copia guardada y la nueva se guarda en segundo
//   plano, así que la próxima vez ya sale al día (una copia guardada nunca deja al usuario
//   clavado en una versión vieja).
// - Archivos propios (JS, iconos...): igual, primero internet con el mismo límite de espera,
//   para que una actualización llegue de una sola vez.
// - Librerías con versión fija (Leaflet en unpkg, SDK de Firebase en gstatic): primero el caché.
//   Su caché NO lleva el número de versión: al subir VERSION no se vuelven a descargar
//   (ahorro de datos móviles en cada actualización).
// - Nunca se guardan: rutas (OSRM), búsquedas (Photon/Nominatim), Firestore/Auth,
//   mosaicos del mapa ni la central.
// Al publicar cambios importantes, sube VERSION para que se borre el caché anterior.
const VERSION = 'v21';
const CACHE = `taxiperote-${VERSION}`;
const CACHE_LIBS = 'taxiperote-libs';      // URLs con versión fija: se conserva entre versiones
const SHELL = [
  './',
  './index.html',
  './ya.html',
  './taxista.html',
  './privacidad.html',
  './manifest.webmanifest',
  './ya.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-180.png',
  './taxista.webmanifest',
  './taxista-icon.svg',
  './taxista-icon-180.png',
  './taxista-icon-192.png',
  './firebase-config.js',
  './firebase-lib.js',
  './actualizar.js'
];
const SIN_CACHE = ['central.html'];        // páginas propias que nunca se guardan
const LIBS = ['unpkg.com'];                // CDN con la versión fija en la URL
const GSTATIC_FIREBASE = '/firebasejs/';   // www.gstatic.com/firebasejs/<versión>/...
const ESPERA_RED = 3500;                   // ms que se espera a internet antes de usar la copia guardada

self.addEventListener('install', e => {
  // Uno por uno y sin usar el caché del navegador: si un archivo falla (señal débil) los demás
  // sí quedan guardados, y nunca se guarda una copia vieja que vendría del caché HTTP.
  e.waitUntil(
    caches.open(CACHE).then(c => Promise.allSettled(
      SHELL.map(u => fetch(new Request(u, { cache: 'reload' })).then(r => (r && r.ok) ? c.put(u, r) : null))
    )).then(() => self.skipWaiting())
  );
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

function sinConexion() {
  return new Response(
    '<!DOCTYPE html><html lang="es-MX"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Sin internet · Taxi Seguro Perote</title>' +
    '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#1C1C1E;color:#fff;' +
    'font:1rem/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;padding:24px;text-align:center}' +
    'h1{font-size:1.3rem;margin:0 0 10px}p{color:#C7C7CC;margin:0 0 18px}' +
    'a.b{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 20px;border-radius:12px;' +
    'background:#25D366;color:#06281A;font-weight:700;text-decoration:none}small{display:block;margin-top:16px;color:#9A9AA0}</style>' +
    '</head><body><main><div style="font-size:2.4rem">🚖</div><h1>Sin internet</h1>' +
    '<p>No pudimos abrir la app. Revisa tus datos o el wifi y vuelve a intentar.</p>' +
    '<a class="b" href="https://wa.me/522821037516">Pedir taxi por WhatsApp</a>' +
    '<small>Taxi Seguro Perote · 282 103 7516</small></main></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

// Primero internet, pero sin dejar al usuario esperando: si en ESPERA_RED no hay respuesta y
// tenemos copia guardada, se muestra la copia y la respuesta nueva se guarda en segundo plano.
function redPrimero(e, esPagina) {
  const r = e.request;
  const red = fetch(r).then(res => guardar(CACHE, r, res));
  const guardada = caches.match(r, { ignoreSearch: true })
    .then(m => m || (esPagina ? caches.match('./index.html') : null))
    .catch(() => null);

  return new Promise(resolve => {
    let listo = false;
    const dar = v => { if (!listo && v) { listo = true; resolve(v); } };
    const reloj = setTimeout(() => {
      guardada.then(m => { if (m && !listo) { e.waitUntil(red.catch(() => {})); dar(m); } });
    }, ESPERA_RED);
    red.then(res => { clearTimeout(reloj); dar(res); })
      .catch(() => {
        clearTimeout(reloj);
        guardada.then(m => dar(m || (esPagina ? sinConexion() : new Response('', { status: 503 }))));
      });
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
    const esPagina = r.mode === 'navigate' || (r.headers.get('accept') || '').includes('text/html');
    e.respondWith(redPrimero(e, esPagina));
    return;
  }

  // Librerías externas con versión fija: primero el caché.
  if (LIBS.includes(u.hostname) || (u.hostname === 'www.gstatic.com' && u.pathname.startsWith(GSTATIC_FIREBASE))) {
    e.respondWith(cachePrimero(e, CACHE_LIBS));
  }
  // Todo lo demás (mosaicos del mapa, OSRM, Photon, Nominatim, Firestore, Auth...) va directo a internet.
});
