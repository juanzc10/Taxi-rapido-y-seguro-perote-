/**
 * Pruebas automáticas de firestore.rules (Taxi Seguro Perote).
 *
 * Se ejecutan contra el emulador oficial de Firestore. Ver pruebas/README.md.
 *
 * Papeles que se prueban:
 *   - cliente anónimo (la app index.html no pide cuenta)
 *   - central (correo de la lista de esCentral(), con correo verificado)
 *   - taxista activo (ficha en /taxistas con activo == true)
 *   - taxista pausado (activo == false)
 *   - taxista no registrado (entró con Google pero no tiene ficha)
 *   - otro taxista (activo, pero el viaje no es suyo)
 */
import { before, after, beforeEach, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection,
  getDocs, query, where, orderBy, limit, serverTimestamp, Timestamp, deleteField
} from 'firebase/firestore';

const AQUI = dirname(fileURLToPath(import.meta.url));

const CENTRAL = 'zavaletacruzadojuandedios@gmail.com';
const T1 = 'taxista1@gmail.com';          // activo, en turno libre
const T2 = 'taxista2@gmail.com';          // activo, otro taxista
const PAUSADO = 'pausado@gmail.com';      // activo == false
const FUERA = 'fuera@gmail.com';          // activo, pero estado == 'fuera'
const NOREG = 'desconocido@gmail.com';    // entró con Google, sin ficha

const N1 = 'Juan Pérez';
const N2 = 'Ana López';

const ACTIVOS = ['pendiente', 'asignado', 'encamino', 'llego'];

let env;
let anon, central, centralSinVerificar, t1, t2, pausado, fuera, noreg;

/** Un pedido nuevo tal como lo manda index.html. */
const pedidoApp = (extra = {}) => ({
  nombre: 'María López',
  recogida: 'Centro de Perote, Plaza de Armas',
  recogidaLat: 19.56138,
  recogidaLon: -97.2425,
  referencia: 'Portón verde',
  destino: 'Terminal de Autobuses ADO Perote',
  destinoLat: 19.56249,
  destinoLon: -97.24348,
  tarifa: 45,
  pago: 'efectivo',
  estado: 'pendiente',
  creado: serverTimestamp(),
  ...extra
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-taxi-perote',
    firestore: {
      rules: readFileSync(join(AQUI, '..', 'firestore.rules'), 'utf8'),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
      port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8089)
    }
  });
  const tok = (email, verificado = true) => ({ email, email_verified: verificado });
  anon = env.unauthenticatedContext().firestore();
  central = env.authenticatedContext('uidCentral', tok(CENTRAL)).firestore();
  centralSinVerificar = env.authenticatedContext('uidCentral2', tok(CENTRAL, false)).firestore();
  t1 = env.authenticatedContext('uidT1', tok(T1)).firestore();
  t2 = env.authenticatedContext('uidT2', tok(T2)).firestore();
  pausado = env.authenticatedContext('uidP', tok(PAUSADO)).firestore();
  fuera = env.authenticatedContext('uidF', tok(FUERA)).firestore();
  noreg = env.authenticatedContext('uidN', tok(NOREG)).firestore();
});

after(async () => { if (env) await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const ts = Timestamp.fromDate(new Date('2026-01-01T12:00:00Z'));

    await setDoc(doc(db, 'taxistas', T1), { nombre: N1, unidad: '190', placas: 'ABC-123', tel: '2821037516', activo: true, estado: 'libre' });
    await setDoc(doc(db, 'taxistas', T2), { nombre: N2, unidad: '191', placas: 'XYZ-987', activo: true, estado: 'libre' });
    await setDoc(doc(db, 'taxistas', PAUSADO), { nombre: 'Pedro Pausa', unidad: '192', activo: false, estado: 'libre' });
    await setDoc(doc(db, 'taxistas', FUERA), { nombre: 'Fuera Turno', unidad: '193', activo: true, estado: 'fuera' });

    await setDoc(doc(db, 'ubicaciones', T2), { lat: 19.56, lon: -97.24, precision: 8, actualizado: ts });

    const base = { recogida: 'Centro de Perote', recogidaLat: 19.56, recogidaLon: -97.24, nombre: 'María', tarifa: 45, pago: 'efectivo', creado: ts };
    await setDoc(doc(db, 'pedidos', 'pPendiente'), { ...base, estado: 'pendiente' });
    await setDoc(doc(db, 'pedidos', 'pAsignado1'), { ...base, estado: 'asignado', taxista: N1, unidad: '190', placas: 'ABC-123' });
    await setDoc(doc(db, 'pedidos', 'pEncamino1'), { ...base, estado: 'encamino', taxista: N1 });
    await setDoc(doc(db, 'pedidos', 'pLlego1'), { ...base, estado: 'llego', taxista: N1 });
    await setDoc(doc(db, 'pedidos', 'pTerminado1'), { ...base, estado: 'terminado', taxista: N1, cobrado: 50 });
    await setDoc(doc(db, 'pedidos', 'pCalificado1'), { ...base, estado: 'terminado', taxista: N1, cobrado: 50, calificacion: 4 });
    await setDoc(doc(db, 'pedidos', 'pAsignado2'), { ...base, estado: 'asignado', taxista: N2 });
    await setDoc(doc(db, 'pedidos', 'pTerminado2'), { ...base, estado: 'terminado', taxista: N2, cobrado: 70 });
    await setDoc(doc(db, 'pedidos', 'pTerminadoSinTaxista'), { ...base, estado: 'terminado' });
    await setDoc(doc(db, 'pedidos', 'pCancelado'), { ...base, estado: 'cancelado', canceladoPor: 'central' });
  });
});

/* ===================================================================== */
describe('pedidos · cliente anónimo (index.html)', () => {
  it('puede crear un pedido como lo manda la app', async () => {
    await assertSucceeds(addDoc(collection(anon, 'pedidos'), pedidoApp()));
  });

  it('puede crear un pedido mínimo (solo recogida, sin destino ni tarifa)', async () => {
    await assertSucceeds(addDoc(collection(anon, 'pedidos'), {
      recogida: 'Mi ubicación', estado: 'pendiente', creado: serverTimestamp()
    }));
  });

  it('puede leer su propio pedido por su código (flujo de seguimiento)', async () => {
    await assertSucceeds(getDoc(doc(anon, 'pedidos', 'pAsignado1')));
  });

  it('NO puede listar los pedidos (no puede cosechar la base)', async () => {
    await assertFails(getDocs(collection(anon, 'pedidos')));
    await assertFails(getDocs(query(collection(anon, 'pedidos'), orderBy('creado', 'desc'), limit(100))));
    await assertFails(getDocs(query(collection(anon, 'pedidos'), where('estado', '==', 'pendiente'))));
  });

  it('NO puede crear con estado distinto de pendiente', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ estado: 'terminado' })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ estado: 'asignado' })));
  });

  it('NO puede crear con fecha falsa (creado debe ser la hora del servidor)', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ creado: Timestamp.fromDate(new Date('2020-01-01')) })));
  });

  it('NO puede crear asignándose un taxista, cobrado, calificación o campos inventados', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ taxista: N1 })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ cobrado: 500 })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ calificacion: 5 })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ basura: 'x' })));
  });

  it('NO puede crear sin recogida o con recogida que no es texto', async () => {
    const { recogida, ...sinRecogida } = pedidoApp();
    await assertFails(addDoc(collection(anon, 'pedidos'), sinRecogida));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ recogida: 123 })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ recogida: 'a'.repeat(300) })));
  });

  it('NO puede inflar el pedido: nombre, referencia y destino deben ser texto corto', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ nombre: 'a'.repeat(80) })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ referencia: 'a'.repeat(200) })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ destino: 'a'.repeat(300) })));
    // Tipos: una lista o un mapa esquivaban el límite de tamaño con .size() antes del arreglo.
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ nombre: ['a'.repeat(50000)] })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ referencia: { x: 'a'.repeat(50000) } })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ destino: ['a'.repeat(50000)] })));
  });

  it('NO puede guardar coordenadas que no son números ni fuera de rango', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ recogidaLat: 'a'.repeat(50000) })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ recogidaLon: ['x'] })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ destinoLat: 'norte' })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ destinoLon: 999 })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ recogidaLat: 1000 })));
  });

  it('NO puede inventar una tarifa que descuadre el reporte del día', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ tarifa: 999999999 })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ tarifa: -100 })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ tarifa: '999999999' })));
  });

  it('NO puede guardar una forma de pago inventada', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ pago: 'bitcoin' })));
    await assertFails(addDoc(collection(anon, 'pedidos'), pedidoApp({ pago: 1 })));
  });

  it('puede cancelar su pedido mientras el taxi no ha llegado', async () => {
    for (const id of ['pPendiente', 'pAsignado1', 'pEncamino1']) {
      await assertSucceeds(updateDoc(doc(anon, 'pedidos', id), { estado: 'cancelado', canceladoPor: 'cliente' }));
      await env.clearFirestore();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const ts = Timestamp.fromDate(new Date('2026-01-01T12:00:00Z'));
        const base = { recogida: 'Centro de Perote', creado: ts };
        await setDoc(doc(ctx.firestore(), 'pedidos', 'pPendiente'), { ...base, estado: 'pendiente' });
        await setDoc(doc(ctx.firestore(), 'pedidos', 'pAsignado1'), { ...base, estado: 'asignado', taxista: N1 });
        await setDoc(doc(ctx.firestore(), 'pedidos', 'pEncamino1'), { ...base, estado: 'encamino', taxista: N1 });
      });
    }
  });

  it('NO puede cancelar cuando el taxi ya llegó, ya terminó o ya estaba cancelado', async () => {
    for (const id of ['pLlego1', 'pTerminado1', 'pCancelado']) {
      await assertFails(updateDoc(doc(anon, 'pedidos', id), { estado: 'cancelado', canceladoPor: 'cliente' }));
    }
  });

  it('NO puede hacerse pasar por la central al cancelar', async () => {
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pPendiente'), { estado: 'cancelado', canceladoPor: 'central' }));
  });

  it('NO puede usar la cancelación para cambiar otros campos ni otros estados', async () => {
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pPendiente'), { estado: 'cancelado', canceladoPor: 'cliente', tarifa: 9999 }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pPendiente'), { estado: 'terminado', canceladoPor: 'cliente' }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pPendiente'), { taxista: N1 }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pPendiente'), { cobrado: 500 }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pAsignado1'), { estado: 'terminado' }));
  });

  it('puede calificar su viaje terminado, una sola vez y de 1 a 5', async () => {
    await assertSucceeds(updateDoc(doc(anon, 'pedidos', 'pTerminado1'), { calificacion: 5 }));
  });

  it('puede calificar un viaje terminado al que la central no le anotó taxista', async () => {
    await assertSucceeds(updateDoc(doc(anon, 'pedidos', 'pTerminadoSinTaxista'), { calificacion: 3 }));
  });

  it('un taxista con sesión abierta también puede calificar ese viaje sin taxista anotado', async () => {
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pTerminadoSinTaxista'), { calificacion: 3 }));
  });

  it('NO puede volver a calificar un viaje ya calificado', async () => {
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pCalificado1'), { calificacion: 1 }));
  });

  it('NO puede calificar fuera de 1 a 5, con decimales ni con texto', async () => {
    for (const v of [0, 6, 100, 4.5, '5', true]) {
      await assertFails(updateDoc(doc(anon, 'pedidos', 'pTerminado1'), { calificacion: v }));
    }
  });

  it('NO puede calificar un viaje que no terminó', async () => {
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pAsignado1'), { calificacion: 5 }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pCancelado'), { calificacion: 5 }));
  });

  it('NO puede borrar un pedido', async () => {
    await assertFails(deleteDoc(doc(anon, 'pedidos', 'pPendiente')));
    await assertFails(deleteDoc(doc(anon, 'pedidos', 'pTerminado1')));
  });
});

/* ===================================================================== */
describe('pedidos · central', () => {
  it('puede listar los últimos 100 pedidos (panel en vivo)', async () => {
    await assertSucceeds(getDocs(query(collection(central, 'pedidos'), orderBy('creado', 'desc'), limit(100))));
  });

  it('puede leer un pedido y asignarle taxista, unidad y placas', async () => {
    await assertSucceeds(getDoc(doc(central, 'pedidos', 'pPendiente')));
    await assertSucceeds(updateDoc(doc(central, 'pedidos', 'pPendiente'), { taxista: N1, unidad: '190', placas: 'ABC-123', estado: 'asignado' }));
  });

  it('puede cancelar y puede cerrar el viaje anotando lo cobrado', async () => {
    await assertSucceeds(updateDoc(doc(central, 'pedidos', 'pAsignado1'), { estado: 'cancelado', canceladoPor: 'central' }));
    await assertSucceeds(updateDoc(doc(central, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: 60 }));
  });

  it('puede capturar un pedido manual (llamada) pendiente o ya asignado', async () => {
    await assertSucceeds(addDoc(collection(central, 'pedidos'), { origen: 'llamada', recogida: 'Calle Madero 12', nombre: 'Ana', pago: 'efectivo', tarifa: 50, estado: 'pendiente', creado: serverTimestamp() }));
    await assertSucceeds(addDoc(collection(central, 'pedidos'), { origen: 'whatsapp', recogida: 'Centro', estado: 'asignado', taxista: N1, unidad: '190', placas: 'ABC-123', creado: serverTimestamp() }));
  });

  it('pedido manual: NO sin recogida, NO asignado sin taxista, NO con origen inventado', async () => {
    await assertFails(addDoc(collection(central, 'pedidos'), { origen: 'llamada', recogida: '', estado: 'pendiente', creado: serverTimestamp() }));
    await assertFails(addDoc(collection(central, 'pedidos'), { origen: 'llamada', recogida: 'Centro', estado: 'asignado', creado: serverTimestamp() }));
    await assertFails(addDoc(collection(central, 'pedidos'), { origen: 'radio', recogida: 'Centro', estado: 'pendiente', creado: serverTimestamp() }));
    await assertFails(addDoc(collection(central, 'pedidos'), { origen: 'llamada', recogida: 'Centro', estado: 'terminado', creado: serverTimestamp() }));
  });

  it('un cliente anónimo NO puede crear pedidos como si fueran de la central', async () => {
    await assertFails(addDoc(collection(anon, 'pedidos'), { origen: 'llamada', recogida: 'Centro', estado: 'asignado', taxista: N1, creado: serverTimestamp() }));
    await assertFails(addDoc(collection(t1, 'pedidos'), { origen: 'llamada', recogida: 'Centro', estado: 'asignado', taxista: N1, creado: serverTimestamp() }));
  });

  it('NO puede borrar pedidos (el historial del reporte queda intacto)', async () => {
    await assertFails(deleteDoc(doc(central, 'pedidos', 'pTerminado1')));
  });

  // Lo que sigue documenta el alcance que tiene la cuenta de la central.
  // Es un riesgo asumido: si le roban esa cuenta de Google, ve y cambia todo.
  // Por eso la única defensa real es la verificación en dos pasos de ese correo.
  it('alcance de la central: puede escribir cualquier campo de un pedido', async () => {
    await assertSucceeds(updateDoc(doc(central, 'pedidos', 'pPendiente'), { campoInventado: 'x', tarifa: 99999, nombre: 'otro' }));
    await assertSucceeds(updateDoc(doc(central, 'pedidos', 'pTerminado1'), { estado: 'pendiente', cobrado: 5000, calificacion: 5 }));
  });

  it('un correo de la central SIN verificar no puede leer ni escribir', async () => {
    await assertFails(getDocs(collection(centralSinVerificar, 'pedidos')));
    await assertFails(updateDoc(doc(centralSinVerificar, 'pedidos', 'pPendiente'), { estado: 'asignado' }));
    await assertFails(getDocs(collection(centralSinVerificar, 'taxistas')));
  });
});

/* ===================================================================== */
describe('pedidos · taxista activo', () => {
  it('ve exactamente la consulta de su app: sus viajes activos', async () => {
    const snap = await assertSucceeds(getDocs(query(collection(t1, 'pedidos'),
      where('taxista', '==', N1), where('estado', 'in', ACTIVOS))));
    if (snap.size !== 3) throw new Error('esperaba 3 viajes activos de ' + N1 + ', llegaron ' + snap.size);
  });

  it('NO puede listar todos los pedidos ni los de otro taxista', async () => {
    await assertFails(getDocs(collection(t1, 'pedidos')));
    await assertFails(getDocs(query(collection(t1, 'pedidos'), where('taxista', '==', N2), where('estado', 'in', ACTIVOS))));
    await assertFails(getDocs(query(collection(t1, 'pedidos'), where('estado', '==', 'pendiente'))));
  });

  it('avanza su viaje: asignado → encamino → llego → terminado', async () => {
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'encamino' }));
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pEncamino1'), { estado: 'llego' }));
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: 45 }));
  });

  it('NO puede cancelar un viaje ni regresarlo de estado', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'cancelado' }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pEncamino1'), { estado: 'asignado' }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'encamino' }));
  });

  it('NO puede cancelar SU viaje haciéndose pasar por el cliente', async () => {
    for (const id of ['pAsignado1', 'pEncamino1']) {
      await assertFails(updateDoc(doc(t1, 'pedidos', id), { estado: 'cancelado', canceladoPor: 'cliente' }));
    }
  });

  it('NO puede ponerse estrellas a sí mismo en SU viaje terminado', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pTerminado1'), { calificacion: 5 }));
  });

  it('sí puede calificar, como pasajero, un viaje que hizo otro taxista', async () => {
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pTerminado2'), { calificacion: 5 }));
  });

  it('sí puede cancelar, como pasajero, un pedido que no es su viaje', async () => {
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pAsignado2'), { estado: 'cancelado', canceladoPor: 'cliente' }));
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pPendiente'), { estado: 'cancelado', canceladoPor: 'cliente' }));
  });

  it('NO puede quedarse con un pedido pendiente sin asignar', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pPendiente'), { estado: 'asignado' }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pPendiente'), { taxista: N1, estado: 'asignado' }));
  });

  it('NO puede tocar el viaje de otro taxista', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado2'), { estado: 'encamino' }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado2'), { estado: 'terminado', cobrado: 100 }));
  });

  it('NO puede cambiar tarifa, taxista ni nombre del cliente', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'encamino', tarifa: 9999 }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'encamino', taxista: N2 }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'encamino', nombre: 'otro' }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'encamino', pago: 'tarjeta' }));
  });

  it('NO puede inflar lo cobrado ni anotarlo sin terminar el viaje', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: 5001 }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: -5 }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: '500' }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'encamino', cobrado: 500 }));
  });

  it('NO puede volver a tocar un viaje ya terminado (ni corregir lo cobrado)', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pTerminado1'), { cobrado: 5000 }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pTerminado1'), { estado: 'terminado', cobrado: 5000 }));
  });

  it('NO puede borrar pedidos', async () => {
    await assertFails(deleteDoc(doc(t1, 'pedidos', 'pAsignado1')));
  });
});

/* ===================================================================== */
describe('pedidos · taxista pausado y no registrado', () => {
  it('el taxista pausado no puede listar ni avanzar ningún viaje', async () => {
    await assertFails(getDocs(query(collection(pausado, 'pedidos'), where('taxista', '==', 'Pedro Pausa'), where('estado', 'in', ACTIVOS))));
    await assertFails(getDocs(collection(pausado, 'pedidos')));
    await assertFails(updateDoc(doc(pausado, 'pedidos', 'pAsignado1'), { estado: 'encamino' }));
  });

  it('el usuario de Google sin ficha no puede listar ni avanzar ningún viaje', async () => {
    await assertFails(getDocs(collection(noreg, 'pedidos')));
    await assertFails(getDocs(query(collection(noreg, 'pedidos'), where('taxista', '==', N1), where('estado', 'in', ACTIVOS))));
    await assertFails(updateDoc(doc(noreg, 'pedidos', 'pAsignado1'), { estado: 'encamino' }));
    await assertFails(deleteDoc(doc(noreg, 'pedidos', 'pAsignado1')));
  });
});

/* ===================================================================== */
describe('ubicación del taxi dentro del viaje', () => {
  const pos = { taxiLat: 19.56, taxiLon: -97.24 };
  const enVivo = () => ({ ...pos, taxiActualizado: serverTimestamp() });
  const borrar = () => ({ taxiLat: deleteField(), taxiLon: deleteField(), taxiActualizado: deleteField() });
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      for (const id of ['pAsignado1', 'pEncamino1', 'pLlego1', 'pAsignado2'])
        await updateDoc(doc(ctx.firestore(), 'pedidos', id), { ...pos, taxiActualizado: Timestamp.fromDate(new Date('2026-01-01T12:00:00Z')) });
    });
  });

  it('el taxista la comparte solo en su viaje activo y dentro de la zona', async () => {
    for (const id of ['pAsignado1', 'pEncamino1', 'pLlego1']) await assertSucceeds(updateDoc(doc(t1, 'pedidos', id), enVivo()));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado2'), enVivo()));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pTerminado1'), enVivo()));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pEncamino1'), { ...enVivo(), taxiLat: 40 }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pEncamino1'), enVivo()));
  });

  it('se borra al terminar (taxista), al cancelar (cliente) y al cerrar o reasignar (central)', async () => {
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: 45, ...borrar() }));
    await assertSucceeds(updateDoc(doc(anon, 'pedidos', 'pEncamino1'), { estado: 'cancelado', canceladoPor: 'cliente', ...borrar() }));
    await assertSucceeds(updateDoc(doc(central, 'pedidos', 'pAsignado1'), { taxista: N2, ...borrar() }));
    await assertSucceeds(updateDoc(doc(central, 'pedidos', 'pAsignado2'), { estado: 'cancelado', canceladoPor: 'central', ...borrar() }));
  });

  it('también se puede cerrar un viaje que nunca tuvo ubicación, o sin borrarla (app vieja)', async () => {
    await assertSucceeds(updateDoc(doc(anon, 'pedidos', 'pPendiente'), { estado: 'cancelado', canceladoPor: 'cliente', ...borrar() }));
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: 45 }));
    await assertSucceeds(updateDoc(doc(anon, 'pedidos', 'pEncamino1'), { estado: 'cancelado', canceladoPor: 'cliente' }));
  });

  it('al cerrar NO se puede cambiar por otra, ni borrar a medias, ni borrarla sin cerrar', async () => {
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', ...enVivo() }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', taxiLat: deleteField() }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pEncamino1'), { estado: 'cancelado', canceladoPor: 'cliente', taxiLat: 19.9 }));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pEncamino1'), borrar()));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado1'), { estado: 'encamino', ...borrar() }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pAsignado2'), { estado: 'terminado', ...borrar() }));
  });
});

/* ===================================================================== */
describe('pasajero a bordo (Iniciar viaje)', () => {
  const sube = () => ({ abordo: serverTimestamp() });
  it('lo marca solo el taxista de ese viaje, cuando ya llegó y una sola vez', async () => {
    await assertFails(updateDoc(doc(t2, 'pedidos', 'pLlego1'), sube()));
    await assertFails(updateDoc(doc(anon, 'pedidos', 'pLlego1'), sube()));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pEncamino1'), sube()));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { abordo: Timestamp.fromDate(new Date('2020-01-01')) }));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { ...sube(), tarifa: 999 }));
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pLlego1'), sube()));
    await assertFails(updateDoc(doc(t1, 'pedidos', 'pLlego1'), sube()));
    await assertSucceeds(updateDoc(doc(t1, 'pedidos', 'pLlego1'), { estado: 'terminado', cobrado: 45 }));
  });
});

/* ===================================================================== */
describe('ubicaciones', () => {
  const pos = () => ({ lat: 19.5614, lon: -97.2425, precision: 7, actualizado: serverTimestamp() });

  it('el taxista en turno comparte su ubicación', async () => {
    await assertSucceeds(setDoc(doc(t1, 'ubicaciones', T1), pos()));
  });

  it('el taxista puede borrar su ubicación al salir de turno', async () => {
    await assertSucceeds(deleteDoc(doc(t1, 'ubicaciones', T1)));
  });

  it('la central lee, lista y borra ubicaciones (mapa de taxistas)', async () => {
    await assertSucceeds(getDocs(collection(central, 'ubicaciones')));
    await assertSucceeds(getDoc(doc(central, 'ubicaciones', T2)));
    await assertSucceeds(deleteDoc(doc(central, 'ubicaciones', T2)));
  });

  it('la central NO escribe ubicaciones (solo el taxista manda su GPS)', async () => {
    await assertFails(setDoc(doc(central, 'ubicaciones', T1), pos()));
  });

  it('un taxista NO puede ver dónde andan los demás', async () => {
    await assertFails(getDoc(doc(t1, 'ubicaciones', T2)));
    await assertFails(getDocs(collection(t1, 'ubicaciones')));
  });

  it('un taxista NO puede escribir ni borrar la ubicación de otro', async () => {
    await assertFails(setDoc(doc(t1, 'ubicaciones', T2), pos()));
    await assertFails(deleteDoc(doc(t1, 'ubicaciones', T2)));
  });

  it('un taxista fuera de turno NO puede seguir mandando su ubicación', async () => {
    await assertFails(setDoc(doc(fuera, 'ubicaciones', FUERA), pos()));
  });

  it('un taxista pausado NO puede mandar ubicación', async () => {
    await assertFails(setDoc(doc(pausado, 'ubicaciones', PAUSADO), pos()));
  });

  it('un usuario de Google sin ficha NO puede mandar, leer ni listar ubicaciones', async () => {
    await assertFails(setDoc(doc(noreg, 'ubicaciones', NOREG), pos()));
    await assertFails(getDoc(doc(noreg, 'ubicaciones', T2)));
    await assertFails(getDocs(collection(noreg, 'ubicaciones')));
  });

  it('el cliente anónimo NO puede leer, listar ni escribir ubicaciones', async () => {
    await assertFails(getDoc(doc(anon, 'ubicaciones', T2)));
    await assertFails(getDocs(collection(anon, 'ubicaciones')));
    await assertFails(setDoc(doc(anon, 'ubicaciones', T1), pos()));
    await assertFails(deleteDoc(doc(anon, 'ubicaciones', T2)));
  });

  it('la ubicación debe traer coordenadas reales de la zona y la hora del servidor', async () => {
    await assertFails(setDoc(doc(t1, 'ubicaciones', T1), { lat: 'x', lon: -97.24, actualizado: serverTimestamp() }));
    await assertFails(setDoc(doc(t1, 'ubicaciones', T1), { lat: 48.85, lon: 2.35, actualizado: serverTimestamp() }));
    await assertFails(setDoc(doc(t1, 'ubicaciones', T1), { lat: 19.56, lon: -97.24, actualizado: Timestamp.fromDate(new Date('2020-01-01')) }));
    await assertFails(setDoc(doc(t1, 'ubicaciones', T1), { lat: 19.56, lon: -97.24, actualizado: serverTimestamp(), basura: 'a'.repeat(50000) }));
  });
});

/* ===================================================================== */
describe('taxistas', () => {
  const ficha = (extra = {}) => ({ nombre: 'Nuevo Taxista', unidad: '200', placas: 'AAA-111', activo: true, estado: 'fuera', ...extra });

  it('la central registra, corrige, pausa y borra taxistas', async () => {
    await assertSucceeds(setDoc(doc(central, 'taxistas', 'nuevo@gmail.com'), ficha()));
    await assertSucceeds(updateDoc(doc(central, 'taxistas', T1), { nombre: 'Juan P. Corregido', unidad: '190', placas: 'ABC-123' }));
    await assertSucceeds(updateDoc(doc(central, 'taxistas', T1), { activo: false }));
    await assertSucceeds(deleteDoc(doc(central, 'taxistas', T1)));
    await assertSucceeds(getDocs(collection(central, 'taxistas')));
  });

  it('la central no puede guardar una ficha mal formada', async () => {
    await assertFails(setDoc(doc(central, 'taxistas', 'malo@gmail.com'), ficha({ nombre: '' })));
    await assertFails(setDoc(doc(central, 'taxistas', 'malo@gmail.com'), ficha({ nombre: 'a'.repeat(61) })));
    await assertFails(setDoc(doc(central, 'taxistas', 'malo@gmail.com'), ficha({ activo: 'si' })));
    await assertFails(setDoc(doc(central, 'taxistas', 'malo@gmail.com'), ficha({ estado: 'descansando' })));
    await assertFails(setDoc(doc(central, 'taxistas', 'malo@gmail.com'), ficha({ extra: 'x' })));
    await assertFails(setDoc(doc(central, 'taxistas', 'malo@gmail.com'), ficha({ placas: 'a'.repeat(16) })));
  });

  it('el taxista lee su propia ficha', async () => {
    await assertSucceeds(getDoc(doc(t1, 'taxistas', T1)));
  });

  it('el taxista pausado, el que está fuera de turno y el no registrado leen su propia ficha', async () => {
    // taxista.html necesita esta lectura para avisar "tu acceso está pausado / no estás registrado".
    await assertSucceeds(getDoc(doc(pausado, 'taxistas', PAUSADO)));
    await assertSucceeds(getDoc(doc(fuera, 'taxistas', FUERA)));
    await assertSucceeds(getDoc(doc(noreg, 'taxistas', NOREG)));
  });

  it('el taxista NO puede leer ni listar las fichas de los demás', async () => {
    await assertFails(getDoc(doc(t1, 'taxistas', T2)));
    await assertFails(getDocs(collection(t1, 'taxistas')));
  });

  it('el taxista activo cambia su turno', async () => {
    await assertSucceeds(updateDoc(doc(t1, 'taxistas', T1), { estado: 'ocupado' }));
    await assertSucceeds(updateDoc(doc(t1, 'taxistas', T1), { estado: 'fuera' }));
    await assertSucceeds(updateDoc(doc(t1, 'taxistas', T1), { estado: 'libre' }));
  });

  it('el taxista NO puede ascenderse: ni activo, ni nombre, ni unidad, ni placas', async () => {
    await assertFails(updateDoc(doc(pausado, 'taxistas', PAUSADO), { activo: true }));
    await assertFails(updateDoc(doc(pausado, 'taxistas', PAUSADO), { activo: true, estado: 'libre' }));
    await assertFails(updateDoc(doc(t1, 'taxistas', T1), { activo: false }));
    await assertFails(updateDoc(doc(t1, 'taxistas', T1), { tel: '0000000000' }));
    await assertFails(updateDoc(doc(t1, 'taxistas', T1), { nombre: N2 }));
    await assertFails(updateDoc(doc(t1, 'taxistas', T1), { unidad: '999' }));
    await assertFails(updateDoc(doc(t1, 'taxistas', T1), { placas: 'ROB-ADO' }));
    await assertFails(updateDoc(doc(t1, 'taxistas', T1), { estado: 'libre', nombre: N2 }));
    await assertFails(updateDoc(doc(t1, 'taxistas', T1), { estado: 'inventado' }));
  });

  it('el taxista NO puede registrarse solo ni borrar su ficha', async () => {
    await assertFails(setDoc(doc(noreg, 'taxistas', NOREG), ficha()));
    await assertFails(deleteDoc(doc(t1, 'taxistas', T1)));
  });

  it('el taxista NO puede tocar la ficha de otro', async () => {
    await assertFails(updateDoc(doc(t1, 'taxistas', T2), { estado: 'fuera' }));
    await assertFails(deleteDoc(doc(t1, 'taxistas', T2)));
  });

  it('el taxista pausado NO puede ponerse libre u ocupado (acceso revocado)', async () => {
    await assertFails(updateDoc(doc(pausado, 'taxistas', PAUSADO), { estado: 'libre' }));
    await assertFails(updateDoc(doc(pausado, 'taxistas', PAUSADO), { estado: 'ocupado' }));
  });

  it('el taxista pausado sí puede salir de turno (limpieza al quitarle el acceso)', async () => {
    await assertSucceeds(updateDoc(doc(pausado, 'taxistas', PAUSADO), { estado: 'fuera' }));
  });

  it('el cliente anónimo NO puede leer, listar ni escribir taxistas', async () => {
    await assertFails(getDoc(doc(anon, 'taxistas', T1)));
    await assertFails(getDocs(collection(anon, 'taxistas')));
    await assertFails(setDoc(doc(anon, 'taxistas', 'pirata@gmail.com'), ficha()));
    await assertFails(updateDoc(doc(anon, 'taxistas', T1), { estado: 'fuera' }));
    await assertFails(deleteDoc(doc(anon, 'taxistas', T1)));
  });
});

/* ===================================================================== */
/**
 * Riesgo asumido y explicado en el informe: el pedido se identifica SOLO por su código
 * (el id aleatorio de 20 caracteres que Firestore le pone). Quien tenga ese código puede
 * leer el pedido, cancelarlo y calificarlo, sin cuenta. Es lo que hace que la app del
 * cliente funcione sin pedirle que se registre. Estas pruebas dejan el límite por escrito:
 * si algún día se cambia, estas pruebas avisan.
 */
describe('límite conocido: el código del pedido es la única llave del cliente', () => {
  it('cualquiera con el código lee el pedido (nombre, dirección, referencia)', async () => {
    for (const db of [anon, noreg, pausado, t2]) {
      await assertSucceeds(getDoc(doc(db, 'pedidos', 'pAsignado1')));
    }
  });

  it('cualquiera con el código puede cancelar ese pedido', async () => {
    await assertSucceeds(updateDoc(doc(noreg, 'pedidos', 'pAsignado1'), { estado: 'cancelado', canceladoPor: 'cliente' }));
  });

  it('cualquiera con el código puede calificar ese viaje terminado', async () => {
    await assertSucceeds(updateDoc(doc(noreg, 'pedidos', 'pTerminado1'), { calificacion: 1 }));
  });

  it('pero sin el código no se puede llegar a ningún pedido (no hay listado)', async () => {
    for (const db of [anon, noreg, pausado]) {
      await assertFails(getDocs(collection(db, 'pedidos')));
      await assertFails(getDocs(query(collection(db, 'pedidos'), orderBy('creado', 'desc'), limit(5))));
    }
  });
});

/* ===================================================================== */
describe('colecciones que no existen en las reglas', () => {
  it('nadie puede crear colecciones nuevas', async () => {
    for (const db of [anon, t1, central, noreg]) {
      await assertFails(setDoc(doc(db, 'inventada', 'x'), { a: 1 }));
      await assertFails(getDoc(doc(db, 'inventada', 'x')));
    }
  });

  it('nadie puede escribir subcolecciones dentro de un pedido', async () => {
    for (const db of [anon, t1, central]) {
      await assertFails(setDoc(doc(db, 'pedidos', 'pAsignado1', 'notas', 'n1'), { a: 1 }));
    }
  });
});

/* ===================================================================== */
describe('resumen/hoy · números públicos para el widget', () => {
  const resumen = (extra = {}) => ({ fecha: '2026-12-16', viajes: 12, espera: 2, enCurso: 3, libres: 4, actualizado: serverTimestamp(), ...extra });

  it('la central lo publica y lo actualiza', async () => {
    await assertSucceeds(setDoc(doc(central, 'resumen', 'hoy'), resumen()));
    await assertSucceeds(setDoc(doc(central, 'resumen', 'hoy'), resumen({ viajes: 13 })));
  });

  it('cualquiera lo lee por su ruta, pero nadie puede listar', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'resumen', 'hoy'), { fecha: '2026-12-16', viajes: 1, espera: 0, enCurso: 0, libres: 1, actualizado: Timestamp.now() }); });
    for (const db of [anon, noreg, t1]) {
      await assertSucceeds(getDoc(doc(db, 'resumen', 'hoy')));
      await assertFails(getDocs(collection(db, 'resumen')));
    }
    await assertFails(getDocs(collection(central, 'resumen')));
  });

  it('nadie más puede escribirlo ni borrarlo', async () => {
    for (const db of [anon, noreg, t1, pausado, centralSinVerificar]) {
      await assertFails(setDoc(doc(db, 'resumen', 'hoy'), resumen()));
    }
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'resumen', 'hoy'), { fecha: '2026-12-16', viajes: 1, espera: 0, enCurso: 0, libres: 1, actualizado: Timestamp.now() }); });
    await assertFails(deleteDoc(doc(central, 'resumen', 'hoy')));
    await assertFails(deleteDoc(doc(anon, 'resumen', 'hoy')));
  });

  it('solo el documento "hoy", solo esos 5 campos y con límites', async () => {
    await assertFails(setDoc(doc(central, 'resumen', 'otro'), resumen()));
    await assertFails(getDoc(doc(anon, 'resumen', 'otro')));
    await assertFails(setDoc(doc(central, 'resumen', 'hoy'), resumen({ nombre: 'María' })));          // dato personal
    await assertFails(setDoc(doc(central, 'resumen', 'hoy'), resumen({ viajes: -1 })));
    await assertFails(setDoc(doc(central, 'resumen', 'hoy'), resumen({ espera: 1000 })));
    await assertFails(setDoc(doc(central, 'resumen', 'hoy'), resumen({ libres: 1.5 })));
    await assertFails(setDoc(doc(central, 'resumen', 'hoy'), resumen({ fecha: 'hoy' })));
    await assertFails(setDoc(doc(central, 'resumen', 'hoy'), resumen({ actualizado: Timestamp.fromDate(new Date('2020-01-01')) })));
  });
});
