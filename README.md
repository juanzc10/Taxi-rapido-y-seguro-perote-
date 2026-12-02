# Taxi Seguro Perote · Taxi rápido y seguro (Perote, Veracruz)

Web app para pedir taxi por WhatsApp con tarifa estimada. Sin claves ni costo: mapa OpenStreetMap, rutas OSRM y búsqueda Photon.

## Archivos
- `index.html`: app principal (mapa, GPS, tarifa por km/minutos, pedido por WhatsApp).
- `central.html`: panel de la central en tiempo real (pedidos, estados, taxista, total del día).
- `taxista.html`: app del taxista (sus viajes en tiempo real, navegación, avanzar estado, turno).
- `firebase-config.js`, `firebase-lib.js`, `firestore.rules`: conexión con Firebase.

## Configuración (en `index.html`)
- Precios: objeto `TARIFA` (banderazo, km, minuto, mínimo, recargo nocturno).
- Tarifas fijas por comunidad: `USAR_TARIFAS_FIJAS` y `TARIFAS_FIJAS`.
- Número de WhatsApp: `NUMERO_WHATSAPP`. Base del taxi: `BASE`.
- Destinos rápidos: arreglo `LUGARES`.

## Publicar
GitHub Pages: Settings › Pages › rama principal, carpeta raíz.

## Activar el panel de central (Firebase, plan gratis)
1. Crea un proyecto en https://console.firebase.google.com y una app **Web**; copia su configuración en `firebase-config.js`.
2. Build › **Firestore Database** › crear base de datos (modo producción).
3. Build › **Authentication** › Sign-in method › activa **Google**. La central entra con su cuenta de Google.
4. En `firestore.rules` pon los correos de la central en `esCentral()` y pega todo en Firestore › Reglas › Publicar.
5. Authentication › Settings › Authorized domains: agrega el dominio donde publiques la app (p. ej. `juanzc10.github.io`).
6. Abre `central.html`, entra con Google con ese correo y deja la pestaña abierta: cada pedido nuevo suena y aparece al instante.

## Activar la app del taxista (`taxista.html`)
1. Publica las reglas nuevas: copia todo `firestore.rules` en Firestore › Reglas › Publicar (agregan la colección `taxistas`).
2. En `central.html` abre **📱 App del taxista** y registra a cada taxista con su **correo de Google**, su **nombre** y su unidad.
3. Al asignar un pedido, escribe en "Taxista / unidad" el **nombre exactamente igual** al registrado (mayúsculas y espacios cuentan).
4. El taxista abre `https://taxiperote.com.mx/taxista.html` en su celular, entra con Google y lo agrega a la pantalla de inicio. Ve solo sus viajes activos, abre la ruta en Google Maps o Waze, marca *Voy en camino* / *Terminar viaje* y cambia su turno (libre / fuera de turno). La central ve ese estado en la lista de registrados.
5. Para quitarle el acceso: ⏸️ (pausar) o ✕ (borrar) en la misma sección. El taxista nunca puede cancelar pedidos ni cambiar otros datos.

Sin configurar Firebase, la app sigue funcionando: el pedido solo llega por WhatsApp.

## Instalar en el celular
Abre la página en Chrome/Safari › menú › "Agregar a pantalla de inicio". Abre a pantalla completa y carga más rápido (manifest + service worker).
