# Pruebas de las reglas de Firestore

Estas pruebas revisan, de forma automática, que `firestore.rules` deje pasar lo que la app
necesita y bloquee todo lo demás. Se corren en el **emulador oficial de Firestore**, en esta
computadora: **no tocan la base de datos real ni cuestan nada**.

## Cómo correrlas

Hace falta **Node.js 18 o más** y **Java 11 o más** (el emulador de Firestore es un programa Java).

```bash
cd pruebas
npm install     # solo la primera vez
npm test
```

Al final aparece algo así:

```
# tests 74
# pass 74
# fail 0
```

Si sale `fail 0`, las reglas están como se espera. Si alguna prueba falla, el mensaje dice
cuál y qué esperaba; **no publiques reglas con pruebas fallando**.

## Qué se prueba

Las pruebas cubren los cuatro papeles de la app y las tres colecciones:

| Papel | Quién es |
|---|---|
| cliente anónimo | el pasajero en `index.html` (nunca se registra) |
| central | el correo de la lista de `esCentral()`, con correo verificado |
| taxista activo | tiene ficha en `taxistas` con `activo: true` |
| taxista pausado | su ficha tiene `activo: false` (la central le quitó el acceso) |
| taxista fuera de turno | ficha activa, pero `estado: 'fuera'` |
| taxista no registrado | entró con Google pero la central no lo registró |
| otro taxista | taxista activo al que ese viaje no le toca |

| Colección | Qué se revisa |
|---|---|
| `pedidos` | crear (tipos y tamaños de cada campo), seguir por código, cancelar, calificar, avanzar el viaje, lo cobrado, no poder listar, no poder borrar |
| `ubicaciones` | solo el taxista en turno manda su GPS, solo la central lo ve, nadie ve al de al lado |
| `taxistas` | solo la central registra y edita fichas; el taxista solo cambia su turno y solo lee la suya |
| cualquier otra | nadie puede crear colecciones nuevas ni subcolecciones |

También hay un bloque llamado **"límite conocido: el código del pedido es la única llave del
cliente"**. No es un error: deja por escrito que quien tenga el código de un pedido puede
leerlo, cancelarlo y calificarlo sin cuenta, porque así funciona la app del pasajero sin
pedirle que se registre. Si algún día se cambia ese diseño, esas pruebas avisan.

## Si cambias las reglas

1. Corre `npm test` **antes** de publicar.
2. Publica `firestore.rules` en Firebase (Firestore › Reglas › Publicar) **antes** de subir el
   código nuevo, como dice el README principal.
3. Sube `VERSION` en `sw.js` si también cambió la app.

## Archivos

- `reglas.test.mjs` — las pruebas.
- `firebase.json` — configuración del emulador (puerto 8089, sin interfaz gráfica).
- `package.json` — dependencias (`firebase-tools`, `@firebase/rules-unit-testing`) y el comando `npm test`.

Nada de esta carpeta se publica en el sitio web; es solo para revisar las reglas.
