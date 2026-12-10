import { Notification } from '../models/notification.model.js';
import { sendToUser } from '../realtime.js';

// Crea una notificación y la empuja por WebSocket al destinatario
// (evento "notification:new" solo para ese usuario).
//
// Reglas:
// - No notifica auto-acciones: si yo comento/reacciono a MI propio
//   contenido, no me llega nada.
// - Dedup: si ya existe una no leída idéntica (mismo actor + tipo +
//   objetivo) no se crea otra — evita spam cuando alguien quita y
//   repone una reacción.
// - Es no-bloqueante para el caller: se invoca con .catch() desde
//   los controllers para que un fallo aquí no rompa la acción
//   principal (crear el comentario, la reacción, etc).
export async function notify({ recipient, actor, type, reaction = null, post = null, comment = null }) {
  if (!recipient || String(recipient) === String(actor)) return;

  const filter = { recipient, actor, type, post, comment, read: false };
  if (reaction) filter.reaction = reaction;
  if (await Notification.exists(filter)) return;

  const doc = await Notification.create({ recipient, actor, type, reaction, post, comment });

  // El payload WS lleva el actor y el post ya populados para que el
  // frontend arme el texto ("X comentó tu publicación '...'") sin
  // otra petición.
  const notification = await doc.populate([
    { path: 'actor', select: 'name lastName' },
    { path: 'post', select: 'title wall' },
    { path: 'comment', select: 'content post' },
  ]);

  sendToUser(recipient, { type: 'notification:new', notification });
}
