import mongoose from 'mongoose';
import { config } from '../config.js';
import {
  deleteObject,
  getPresignedGetUrl,
  getPresignedPutUrl,
  headObject,
} from '../lib/r2.js';
import { TopicItem } from '../models/topicItem.model.js';
import { UploadQuota } from '../models/uploadQuota.model.js';
import { UploadReservation } from '../models/uploadReservation.model.js';
import {
  canManageItem,
  isTopicClosed,
  loadWallTopic,
} from '../utils/topicAccess.js';
import {
  buildFileKey,
  isAllowedFile,
  isKeyInsidePrefix,
  isSafeUrl,
} from '../utils/fileTypes.js';
import { olderThanCursor, parseLimit } from '../utils/pagination.js';

const validId = (value) => mongoose.isValidObjectId(value);
const userId = (req) => req.user.sub;

// Helper: un tema cerrado rechaza subidas y gestión de miembros.
function rejectIfClosed(topic, res) {
  if (!isTopicClosed(topic)) return false;
  res.status(423).json({
    error: 'El tema está cerrado: el temporizador venció',
    closesAt: topic.closesAt,
  });
  return true;
}

const isR2NotFound = (err) =>
  err.$metadata?.httpStatusCode === 404 ||
  err.name === 'NoSuchKey' ||
  err.name === 'NotFound';

// POST /walls/:wallId/topics/:topicId/items/links  (miembro, tema abierto)
// Agrega un enlace al tema. No pasa por R2. Solo http/https.
export async function createLink(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall, topic } = ctx;
  if (rejectIfClosed(topic, res)) return;

  const { name, url } = req.body;
  const item = await TopicItem.create({
    topic: topic._id,
    wall: wall._id,
    type: 'link',
    name,
    url,
    author: userId(req),
  });

  res.status(201).json({ item: await item.populate('author', 'name lastName') });
}

// POST /walls/:wallId/topics/:topicId/items/presign  (miembro, tema abierto)
// Paso 1 del flujo de subida: valida tamaño/tipo, reserva cuota de
// forma ATÓMICA y devuelve URL prefirmada + reservationId.
// El archivo NUNCA pasa por este servidor.
export async function presignUpload(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall, topic } = ctx;
  if (rejectIfClosed(topic, res)) return;

  const { filename, contentType, size } = req.body;
  const me = userId(req);
  const { upload } = config;

  if (!Number.isFinite(size) || size <= 0) {
    return res.status(400).json({ error: 'size debe ser un número mayor que 0' });
  }
  if (size > config.r2.maxUploadBytes) {
    return res.status(413).json({
      error: `El archivo supera el máximo de ${config.r2.maxUploadBytes / 1024 / 1024} MB`,
    });
  }
  if (!isAllowedFile(filename, contentType)) {
    return res
      .status(415)
      .json({ error: 'Tipo de archivo no permitido en el muro' });
  }

  // --- Reserva atómica de cuota por usuario/muro/ventana ---
  // $inc+upsert garantiza que presigns concurrentes se serializan:
  // solo una puede ocupar el último cupo disponible.
  const windowMs = upload.windowHours * 3600_000;
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const resetsAt = new Date(windowStart.getTime() + windowMs);
  const quota = await UploadQuota.findOneAndUpdate(
    { user: me, wall: wall._id, windowStart },
    { $inc: { count: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  const release = () =>
    UploadQuota.updateOne({ _id: quota._id }, { $inc: { count: -1 } });

  const tooMany = (body) => {
    res.set('Retry-After', Math.max(1, Math.ceil((resetsAt - Date.now()) / 1000)));
    return res.status(429).json({ limit: upload.maxFilesPerUser, windowHours: upload.windowHours, resetsAt, ...body });
  };

  try {
    if (quota.count > upload.maxFilesPerUser) {
      await release();
      return tooMany({
        error: 'Límite de subidas alcanzado para esta ventana',
        reason: 'user_limit',
      });
    }

    // --- Cuotas agregadas sobre reservas confirmadas ---
    const [wallFiles, wallBytesAgg, topicUserFiles] = await Promise.all([
      UploadReservation.countDocuments({ wall: wall._id, status: 'confirmed' }),
      UploadReservation.aggregate([
        { $match: { wall: wall._id, status: 'confirmed' } },
        { $group: { _id: null, total: { $sum: '$size' } } },
      ]),
      UploadReservation.countDocuments({
        topic: topic._id,
        user: me,
        status: 'confirmed',
      }),
    ]);
    const wallBytes = wallBytesAgg[0]?.total ?? 0;

    if (wallFiles >= upload.wallMaxFiles || wallBytes + size > upload.wallMaxBytes) {
      await release();
      return tooMany({
        error: 'Este muro alcanzó su tope de almacenamiento',
        reason: 'wall_limit',
        wallFiles,
        wallBytes,
      });
    }
    if (topicUserFiles >= upload.topicMaxFilesPerUser) {
      await release();
      return tooMany({
        error: 'Alcanzaste el tope de archivos en este tema',
        reason: 'topic_limit',
      });
    }

    const key = buildFileKey(wall.id, topic.id, filename);
    const reservation = await UploadReservation.create({
      user: me,
      wall: wall._id,
      topic: topic._id,
      key,
      size,
      expiresAt: new Date(Date.now() + upload.pendingTtlMinutes * 60_000),
    });

    const url = await getPresignedPutUrl(
      key,
      contentType || 'application/octet-stream',
    );

    res.json({
      url,
      key,
      expiresIn: config.r2.presignExpires,
      reservationId: reservation.id,
    });
  } catch (err) {
    // La reserva de cuota no se deja consumida si algo falló después.
    await release().catch(() => {});
    throw err;
  }
}

// POST /walls/:wallId/topics/:topicId/items/confirm  (miembro)
// Paso 3 del flujo: tras el PUT a R2, exige una reserva pending
// (una key solo se confirma una vez) y verifica con HeadObject el
// tamaño REAL. Todo fallo posterior borra el objeto/reserva.
export async function confirmUpload(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall, topic } = ctx;
  const me = userId(req);

  const { key, name } = req.body;
  if (!isKeyInsidePrefix(key, wall.id, topic.id)) {
    return res.status(400).json({ error: 'Key inválida para este tema' });
  }

  const reservation = await UploadReservation.findOne({
    key,
    user: me,
    status: 'pending',
  });
  if (!reservation) {
    return res
      .status(409)
      .json({ error: 'Subida no autorizada o ya confirmada' });
  }

  let head;
  try {
    head = await headObject(key);
  } catch (err) {
    if (isR2NotFound(err)) {
      await reservation.deleteOne();
      return res.status(404).json({ error: 'El archivo no llegó a R2' });
    }
    throw err;
  }

  if (head.ContentLength > config.r2.maxUploadBytes) {
    await deleteObject(key);
    await reservation.deleteOne();
    return res.status(413).json({
      error: `El archivo supera el máximo de ${config.r2.maxUploadBytes / 1024 / 1024} MB`,
    });
  }

  // El tema pudo cerrarse entre el presign y el confirm: borramos el
  // objeto para no dejarlo huérfano.
  if (isTopicClosed(topic)) {
    await deleteObject(key);
    await reservation.deleteOne();
    return res.status(423).json({
      error: 'El tema está cerrado: el temporizador venció',
      closesAt: topic.closesAt,
    });
  }

  try {
    const item = await TopicItem.create({
      topic: topic._id,
      wall: wall._id,
      type: 'file',
      name: name || key.split('/').pop().replace(/^[0-9a-f-]{36}-/, ''),
      fileKey: key,
      fileSize: head.ContentLength,
      mimeType: head.ContentType,
      author: me,
    });
    reservation.status = 'confirmed';
    reservation.expiresAt = null;
    await reservation.save();

    res.status(201).json({ item: await item.populate('author', 'name lastName') });
  } catch (err) {
    // Compensación: sin ítem no debe quedar objeto ni reserva.
    await deleteObject(key).catch(() => {});
    await reservation.deleteOne().catch(() => {});
    throw err;
  }
}

// GET /walls/:wallId/topics/:topicId/items/quota  (miembro)
// Estado de cuota para que el frontend muestre "X de N subidas"
// antes de intentar subir.
export async function getUploadQuota(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall } = ctx;
  const { upload } = config;

  const windowMs = upload.windowHours * 3600_000;
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);

  const [quota, wallFiles, wallBytesAgg] = await Promise.all([
    UploadQuota.findOne({ user: userId(req), wall: wall._id, windowStart }),
    UploadReservation.countDocuments({ wall: wall._id, status: 'confirmed' }),
    UploadReservation.aggregate([
      { $match: { wall: wall._id, status: 'confirmed' } },
      { $group: { _id: null, total: { $sum: '$size' } } },
    ]),
  ]);

  const used = quota?.count ?? 0;
  res.json({
    used,
    limit: upload.maxFilesPerUser,
    remaining: Math.max(0, upload.maxFilesPerUser - used),
    resetsAt: new Date(windowStart.getTime() + windowMs),
    wallFiles,
    wallBytes: wallBytesAgg[0]?.total ?? 0,
  });
}

// GET /walls/:wallId/topics/:topicId/items  (miembro)
// Paginación cursor-based: ?limit (default 50, máx 200), ?cursor = id
// del último ítem de la página anterior. Misma convención que posts.
export async function listItems(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;

  const limit = parseLimit(req.query.limit, { defaultValue: 50, max: 200 });
  const filter = { topic: ctx.topic._id };

  if (req.query.cursor) {
    const { cursor } = req.query;
    if (!validId(cursor)) return res.status(400).json({ error: 'Cursor inválido' });
    const cursorItem = await TopicItem.findById(cursor).select('createdAt');
    if (!cursorItem) return res.status(404).json({ error: 'Cursor no encontrado' });
    Object.assign(filter, olderThanCursor(cursorItem.createdAt, cursor));
  }

  const docs = await TopicItem.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('author', 'name lastName');

  const hasMore = docs.length > limit;
  const items = docs.slice(0, limit);
  const nextCursor = hasMore ? items[items.length - 1].id : null;

  res.json({ items, nextCursor });
}

// PATCH /walls/:wallId/topics/:topicId/items/:itemId
// Renombra (solo la BD; el objeto en R2 conserva su key).
// Owner: siempre. Miembro: ventana activa + tema abierto + suyo.
export async function renameItem(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall, topic } = ctx;

  const item = await loadItem(req, res, topic);
  if (!item) return;

  if (!canManageItem(wall, topic, item, userId(req))) {
    return res.status(403).json({
      error: 'No puedes renombrar este ítem',
    });
  }

  item.name = req.body.name;
  await item.save();
  res.json({ item: await item.populate('author', 'name lastName') });
}

// DELETE /walls/:wallId/topics/:topicId/items/:itemId
// Mismos permisos que renombrar. Borra primero el registro y después
// el objeto en R2 (DeleteObject es idempotente: 204 aunque no exista).
export async function deleteItem(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall, topic } = ctx;

  const item = await loadItem(req, res, topic);
  if (!item) return;

  if (!canManageItem(wall, topic, item, userId(req))) {
    return res.status(403).json({
      error: 'No puedes eliminar este ítem',
    });
  }

  await item.deleteOne();

  if (item.type === 'file' && item.fileKey) {
    try {
      await deleteObject(item.fileKey);
    } catch (err) {
      // El registro ya se borró: un objeto huérfano lo limpia el
      // script cleanup:orphans. No rompemos la respuesta.
      console.error(`No se pudo borrar ${item.fileKey} de R2: ${err.message}`);
    }
  }

  res.status(204).end();
}

// GET /walls/:wallId/topics/:topicId/items/:itemId/url  (miembro)
// URL prefirmada de descarga con Content-Disposition "attachment"
// (un HTML/SVG se descarga, no se ejecuta en el navegador).
export async function getItemUrl(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { topic } = ctx;

  const item = await loadItem(req, res, topic);
  if (!item) return;

  if (item.type === 'link') {
    // Doble chequeo: URLs antiguas podrían no ser http/https.
    if (!isSafeUrl(item.url)) {
      return res.status(400).json({ error: 'URL de enlace no válida' });
    }
    return res.json({ url: item.url });
  }

  const url = await getPresignedGetUrl(item.fileKey, item.name);
  res.json({ url, expiresIn: config.r2.presignExpires });
}

// Carga el ítem verificando que pertenece al tema de la ruta
// (evita operar ítems de otro tema/muro adivinando el id).
async function loadItem(req, res, topic) {
  const { itemId } = req.params;
  if (!validId(itemId)) {
    res.status(400).json({ error: 'ID inválido' });
    return null;
  }
  const item = await TopicItem.findOne({ _id: itemId, topic: topic._id });
  if (!item) {
    res.status(404).json({ error: 'Ítem no encontrado' });
    return null;
  }
  return item;
}
