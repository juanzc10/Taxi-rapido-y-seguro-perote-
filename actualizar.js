// Actualización automática de la app (cliente, taxista y central).
// - Registra el service worker y lo revisa al volver a abrir la app, al recuperar internet y cada 5 minutos.
// - Cuando hay versión nueva, recarga sola si es seguro (sin viaje activo / sin captura a medias);
//   si no es seguro, muestra la franja "Hay una versión nueva · Actualizar".
// Cada página puede definir window.puedeRecargar = () => true/false para decir cuándo es seguro.
(function () {
  if (!('serviceWorker' in navigator)) return;
  var hayNueva = false, yaControlado = !!navigator.serviceWorker.controller, franja = null;

  // Red de seguridad para el pasajero: si tiene un pedido en curso guardado en el teléfono,
  // nunca se recarga sola (lo guarda index.html al mandar el pedido por WhatsApp).
  // Solo aplica en la página del cliente, la que trae la caja de seguimiento (#seg).
  function pedidoEnCurso() {
    if (!document.getElementById('seg')) return false;
    try {
      var g = JSON.parse(localStorage.getItem('taxiPedidoActivo') || 'null');
      return !!(g && typeof g.id === 'string' && Date.now() - g.t < 4 * 3600 * 1000);
    } catch (e) { return false; }
  }
  function seguro() {
    if (pedidoEnCurso()) return false;
    try { return typeof window.puedeRecargar === 'function' ? !!window.puedeRecargar() : true; } catch (e) { return true; }
  }
  function mostrarFranja() {
    if (franja || !document.body) return;
    franja = document.createElement('div');
    franja.setAttribute('role', 'status');
    franja.setAttribute('aria-live', 'polite');
    franja.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:3000;max-width:460px;margin:0 auto;display:flex;gap:10px;align-items:center;justify-content:space-between;background:#0A5CB8;color:#fff;border-radius:14px;padding:10px 12px 10px 14px;font:600 .9rem system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.5)';
    var t = document.createElement('span'); t.textContent = '🔄 Hay una versión nueva';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Actualizar';
    b.style.cssText = 'border:none;border-radius:10px;min-height:44px;padding:0 16px;font:700 .95rem system-ui,sans-serif;background:#fff;color:#0A4FA8;cursor:pointer';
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
    var ultima = 0;
    // Sin señal no se revisa, y no se revisa más de una vez por minuto (ahorra datos móviles
    // cuando el usuario entra y sale de la app muchas veces).
    var revisar = function () {
      if (navigator.onLine === false) return;
      var ahora = Date.now();
      if (ahora - ultima < 60000) return;
      ultima = ahora;
      reg.update().catch(function () {});
    };
    document.addEventListener('visibilitychange', function () { if (!document.hidden) revisar(); });
    window.addEventListener('online', function () { ultima = 0; revisar(); });
    setInterval(revisar, 5 * 60 * 1000);
    revisar();
  }).catch(function () {});
})();
