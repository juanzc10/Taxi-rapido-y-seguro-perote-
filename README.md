# Taxi Seguro Perote · Taxi rápido y seguro (Perote, Veracruz)

Web app para pedir taxi por WhatsApp con tarifa estimada. Sin claves ni costo: mapa OpenStreetMap, rutas OSRM y búsqueda Photon.

## Archivos
- `index.html`: app principal (mapa, GPS, tarifa por km/minutos, pedido por WhatsApp).
- `central.html`: panel de la central en tiempo real (pedidos, estados, taxista, total del día).
- `taxista.html`: app del taxista (sus viajes en tiempo real, navegación, avanzar estado, turno y ubicación en vivo mientras está en turno).
- `ya.html` + `ya.webmanifest`: ícono **Taxi YA**, pide el taxi con un toque (abre `index.html?ya=1`, toma el GPS y manda el pedido a WhatsApp tras 4 s con botón Cancelar). Abierto en el navegador, `ya.html` explica cómo poner el ícono en el celular (botón en Android, pasos en iPhone). La app muestra el aviso "Pon Taxi YA en tu celular" a quien ya pidió antes.
- Botón **Pedir taxi aquí**: con solo la recogida ya se puede pedir; el destino es opcional (se le dice al taxista).
- `privacidad.html`: aviso de privacidad.
- `actualizar.js`: actualización automática de las tres apps (ver abajo).
- `firebase-config.js`, `firebase-lib.js`, `firestore.rules`: conexión con Firebase.

## Configuración (en `index.html`)
- Precios: objeto `TARIFA` (banderazo, km, minuto, mínimo, recargo nocturno).
- Tarifas fijas por comunidad: `USAR_TARIFAS_FIJAS` y `TARIFAS_FIJAS`.
- Número de WhatsApp: `NUMERO_WHATSAPP`. Base del taxi: `BASE`.
- Formas de pago: objeto `PAGOS` (efectivo, transferencia, tarjeta). Datos de la cuenta para transferencias: `CLABE`, `BANCO`, `TITULAR`.
- La tarjeta se cobra de forma manual (terminal o link de pago que manda la central por WhatsApp). La guía opcional para cobrar con Jelou está en `JELOU-PAGO.md`.
- Destinos rápidos: arreglo `LUGARES`.

## Publicar
GitHub Pages: Settings › Pages › rama principal, carpeta raíz.

## Activar el panel de central (Firebase, plan gratis)
1. Crea un proyecto en https://console.firebase.google.com y una app **Web**; copia su configuración en `firebase-config.js`.
2. Build › **Firestore Database** › crear base de datos (modo producción).
3. Build › **Authentication** › Sign-in method › activa **Google**. La central entra con su cuenta de Google.
4. En `firestore.rules` pon los correos de la central en `esCentral()` y pega todo en Firestore › Reglas › Publicar.
5. Authentication › Settings › Authorized domains: agrega el dominio donde publiques la app (p. ej. `taxiperote.com.mx`, `www.taxiperote.com.mx` y `juanzc10.github.io`).
6. Abre `central.html`, entra con Google con ese correo y deja la pestaña abierta: cada pedido nuevo suena y aparece al instante.

## Activar la app del taxista (`taxista.html`)
1. Publica las reglas nuevas: copia todo `firestore.rules` en Firestore › Reglas › Publicar (agregan la colección `taxistas`).
2. En `central.html` abre **📱 App del taxista** y registra a cada taxista con su **correo de Google**, su **nombre**, su **número de taxi** y sus **placas** (✏️ para corregir).
3. Al asignar un pedido escribe el nombre o el número de taxi ("190", "Taxi 190"): central lo busca, muestra ✅ con taxi y placas y guarda el nombre exacto de la ficha. Si no coincide, avisa ⚠️ y pide confirmar.
4. El taxista abre `https://taxiperote.com.mx/taxista.html` en su celular, entra con Google y lo agrega a la pantalla de inicio. Ve solo sus viajes activos, abre la ruta en Google Maps o Waze, marca *Voy en camino*, *📍 Ya llegué* y *Terminar viaje* (anota lo que cobró) y cambia su turno. Si la central o el cliente cancelan su viaje, recibe aviso con sonido.
5. Para quitarle el acceso: ⏸️ (pausar) o ✕ (borrar) en la misma sección. El taxista nunca puede cancelar pedidos ni cambiar otros datos.

Sin configurar Firebase, la app sigue funcionando: el pedido solo llega por WhatsApp.

## Ubicación en vivo y mapa de la central
- Requiere publicar `firestore.rules` completo (incluye la colección `ubicaciones`).
- El taxista, en turno (libre/ocupado), comparte su GPS desde `taxista.html`; al salir de turno se borra. Debe dejar la pantalla abierta (iPhone detiene el GPS con la pantalla bloqueada).
- En `central.html`, **🗺️ Mapa de taxistas** muestra libres, ocupados, sin señal (más de 3 min) y pedidos; para cada pedido pendiente sugiere al taxista libre más cercano con botón "Asignar".

## Central: otras herramientas
- **Alertas:** el pedido pendiente muestra su espera; a los 3 min se pone en rojo y el sonido se repite. También suena cuando el taxista marca *Ya llegué* y cuando un cliente cancela.
- **🔔 / 🔆:** sonido y pantalla siempre encendida (con la pantalla apagada el celular pausa la página y no suena). Vibra con cada aviso.
- **Lista de taxistas:** libres / ocupados / fuera de turno. Los registrados con app (📱) se comparten entre aparatos (turno, teléfono, taxi); los demás se guardan en el aparato. 📞 para llamar o mandar WhatsApp.
- **➕ Nuevo pedido:** captura los pedidos que llegan por llamada, WhatsApp o en persona (recogida, cliente, tarifa, forma de pago y, si quieres, el taxista). Así también llegan a la app del taxista y entran al reporte.
- **📲 Mensajes** en cada pedido: mandar el viaje al taxista por WhatsApp y copiar el mensaje para el cliente (taxi, placas, conductor) o el aviso de "ya llegó".
- **📊 Reporte:** viajes terminados por taxista (hoy, ayer, 7 días, mes), total por forma de pago, calificación promedio ⭐, comisión opcional y descarga CSV. El monto es lo anotado como cobrado al terminar; si no se anotó, la tarifa estimada.

## Lo que ve el cliente
- Al volver de WhatsApp, un aviso en vivo: recibido → taxi asignado (taxi, placas, conductor) → en camino → ya llegó → terminado.
- Puede **cancelar** mientras el taxi no ha llegado y **calificar** el viaje (1 a 5 ⭐) al terminar.
- La forma de pago elegida se guarda en el pedido.

## Actualización automática
- Las tres apps revisan si hay versión nueva al volver a abrirse, al recuperar internet y cada 5 minutos, y se recargan solas cuando es seguro (sin viaje activo, sin pedido a medias); si no, muestran "Hay una versión nueva · Actualizar".
- **Al publicar cambios, sube `VERSION` en `sw.js`.** Si cambias `firestore.rules`, publícalas en Firebase **antes** de subir el código.

## Instalar en el celular
Abre la página en Chrome/Safari › menú › "Agregar a pantalla de inicio". Abre a pantalla completa y carga más rápido (manifest + service worker).
Para el botón de un toque, agrega también `https://taxiperote.com.mx/ya.html` (queda como segundo ícono **Taxi YA**). Primero haz un pedido normal para que la app guarde tu nombre.
