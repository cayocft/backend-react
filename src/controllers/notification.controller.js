import mongoose from 'mongoose';
import { Notification } from '../models/notification.model.js';
import { olderThanCursor, parseLimit } from '../utils/pagination.js';

const validId = (value) => mongoose.isValidObjectId(value);

const POPULATE = [
  { path: 'actor', select: 'name lastName' },
  { path: 'post', select: 'title wall' },
  { path: 'comment', select: 'content post' },
];

// GET /api-backend/notifications  (requiere token)
// Historial de MIS notificaciones, más recientes primero, con
// paginación por cursor y el conteo de no leídas (para el badge 🔔).
export async function listNotifications(req, res) {
  const limit = parseLimit(req.query.limit, { defaultValue: 20 });
  const filter = { recipient: req.user.sub };

  if (req.query.cursor) {
    const { cursor } = req.query;
    if (!validId(cursor)) return res.status(400).json({ error: 'Cursor inválido' });
    const cursorDoc = await Notification.findById(cursor).select('createdAt');
    if (!cursorDoc) return res.status(404).json({ error: 'Cursor no encontrado' });
    Object.assign(filter, olderThanCursor(cursorDoc.createdAt, cursor));
  }

  const docs = await Notification.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate(POPULATE);

  const hasMore = docs.length > limit;
  const notifications = docs.slice(0, limit);
  const nextCursor = hasMore ? notifications[notifications.length - 1].id : null;
  const unreadCount = await Notification.countDocuments({
    recipient: req.user.sub,
    read: false,
  });

  res.json({ notifications, nextCursor, unreadCount });
}

// GET /api-backend/notifications/unread-count  (requiere token)
// Solo el número — para el badge sin traer la lista completa.
export async function unreadCount(req, res) {
  const count = await Notification.countDocuments({
    recipient: req.user.sub,
    read: false,
  });
  res.json({ unreadCount: count });
}

// PUT /api-backend/notifications/:id/read  (requiere token)
// Marca una notificación como leída (solo su destinatario).
export async function markRead(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const notification = await Notification.findById(id);
  if (!notification) return res.status(404).json({ error: 'Notificación no encontrada' });
  if (notification.recipient.toString() !== req.user.sub) {
    return res.status(403).json({ error: 'Solo el destinatario puede marcar esta notificación' });
  }

  notification.read = true;
  await notification.save();
  res.json({ notification });
}

// PUT /api-backend/notifications/read-all  (requiere token)
// Marca TODAS las notificaciones del usuario como leídas.
export async function markAllRead(req, res) {
  const { modifiedCount } = await Notification.updateMany(
    { recipient: req.user.sub, read: false },
    { read: true },
  );
  res.json({ marked: modifiedCount });
}
