// Actualización automática de la app (cliente, taxista y central).
// - Registra el service worker y lo revisa al volver a abrir la app, al recuperar internet y cada 5 minutos.
// - Cuando hay versión nueva, recarga sola si es seguro (sin viaje activo / sin captura a medias);
//   si no es seguro, muestra la franja "Hay una versión nueva · Actualizar".
// Cada página puede definir window.puedeRecargar = () => true/false para decir cuándo es seguro.
(function () {
  if (!('serviceWorker' in navigator)) return;
  var hayNueva = false, yaControlado = !!navigator.serviceWorker.controller, franja = null;

  function seguro() {
    try { return typeof window.puedeRecargar === 'function' ? !!window.puedeRecargar() : true; } catch (e) { return true; }
  }
  function mostrarFranja() {
    if (franja || !document.body) return;
    franja = document.createElement('div');
    franja.setAttribute('role', 'status');
    franja.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:3000;max-width:460px;margin:0 auto;display:flex;gap:10px;align-items:center;justify-content:space-between;background:#0A84FF;color:#fff;border-radius:14px;padding:10px 12px 10px 14px;font:600 .9rem system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.5)';
    var t = document.createElement('span'); t.textContent = '🔄 Hay una versión nueva';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Actualizar';
    b.style.cssText = 'border:none;border-radius:10px;padding:9px 14px;font:700 .9rem system-ui,sans-serif;background:#fff;color:#0A4FA8;cursor:pointer';
    b.onclick = function () { location.reload(); };
    franja.append(t, b); document.body.appendChild(franja);
  }
  function intentar() {
    if (!hayNueva) return;
    if (seguro()) location.reload(); else mostrarFranja();
  }

  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (!yaControlado) { yaControlado = true; return; }   // primera instalación: no es una actualización
    hayNueva = true; intentar();
  });
  setInterval(intentar, 20000);   // si no era seguro, vuelve a intentar cuando ya lo sea

  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
    var revisar = function () { reg.update().catch(function () {}); };
    document.addEventListener('visibilitychange', function () { if (!document.hidden) revisar(); });
    window.addEventListener('online', revisar);
    setInterval(revisar, 5 * 60 * 1000);
    revisar();
  }).catch(function () {});
})();
