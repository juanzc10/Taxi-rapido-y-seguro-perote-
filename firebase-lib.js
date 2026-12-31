import { firebaseConfig, firebaseListo } from './firebase-config.js';
const V = '10.14.1', B = `https://www.gstatic.com/firebasejs/${V}/`;
let cargado = null;
// Carga Firebase solo si ya está configurado (si no, la app funciona igual solo con WhatsApp).
export function fb() {
  if (!firebaseListo()) return Promise.resolve(null);
  if (!cargado) cargado = (async () => {
    const [app, fs, au] = await Promise.all([import(B + 'firebase-app.js'), import(B + 'firebase-firestore.js'), import(B + 'firebase-auth.js')]);
    const a = app.initializeApp(firebaseConfig);
    return { fs, au, db: fs.getFirestore(a), auth: au.getAuth(a) };
  })();
  cargado.catch(() => { cargado = null; });   // si falló (sin señal), reintenta la próxima vez
  return cargado;
}
export async function registrarPedido(p) {
  const f = await fb(); if (!f) return false;
  const { collection, addDoc, serverTimestamp } = f.fs;
  const ref = await addDoc(collection(f.db, 'pedidos'), { ...p, estado: 'pendiente', creado: serverTimestamp() });
  return ref.id;
}
// Quita del pedido la última ubicación del taxi (al cerrar el viaje o al pasarlo a otro taxista).
export const sinUbicacion = f => ({ taxiLat: f.fs.deleteField(), taxiLon: f.fs.deleteField(), taxiActualizado: f.fs.deleteField() });
// Cierra un viaje (terminado o cancelado) y borra la última ubicación del taxi.
// Si las reglas publicadas no dejan borrarla, el viaje se cierra de todos modos.
export async function cerrarPedido(f, id, datos) {
  const { doc, updateDoc } = f.fs, ref = doc(f.db, 'pedidos', id);
  try { await updateDoc(ref, { ...datos, ...sinUbicacion(f) }); }
  catch (e) { if (e.code !== 'permission-denied') throw e; await updateDoc(ref, datos); }
}
// El cliente cancela su propio pedido (por su código).
export async function cancelarPedido(id) {
  const f = await fb(); if (!f) throw new Error('sin conexión');
  await cerrarPedido(f, id, { estado: 'cancelado', canceladoPor: 'cliente' });
}
// El cliente califica su viaje terminado (1 a 5).
export async function calificarPedido(id, n) {
  const f = await fb(); if (!f) throw new Error('sin conexión');
  const { doc, updateDoc } = f.fs;
  await updateDoc(doc(f.db, 'pedidos', id), { calificacion: n });
}
// Sigue un pedido en vivo (el cliente solo puede leer el suyo, por su código). Devuelve la función para dejar de seguirlo.
export async function seguirPedido(id, alCambiar, alFallar) {
  const f = await fb(); if (!f) return () => {};
  const { doc, onSnapshot } = f.fs;
  return onSnapshot(doc(f.db, 'pedidos', id),
    s => alCambiar(s.exists() ? s.data() : null),
    e => alFallar && alFallar(e));
}
// Lee el pedido directo del servidor (no del caché). Sirve para refrescar al volver de WhatsApp,
// porque en iPhone el escucha en vivo puede quedarse dormido mientras Safari está en segundo plano.
export async function leerPedido(id) {
  const f = await fb(); if (!f) return undefined;
  const { doc, getDocFromServer } = f.fs;
  const s = await getDocFromServer(doc(f.db, 'pedidos', id));
  return s.exists() ? s.data() : null;
}
