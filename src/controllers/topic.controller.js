import mongoose from 'mongoose';
import { deleteObject } from '../lib/r2.js';
import { Topic } from '../models/topic.model.js';
import { TopicItem } from '../models/topicItem.model.js';
import { Wall } from '../models/wall.model.js';
import {
  isOwner,
  isTopicClosed,
  loadWallTopic,
  memberEditActive,
} from '../utils/topicAccess.js';
import { isWallMember } from '../utils/wallAccess.js';

const validId = (value) => mongoose.isValidObjectId(value);
const userId = (req) => req.user.sub;

// POST /walls/:wallId/topics  (requiere token, solo owner)
// Body: { title, kind: 'normal'|'timer', closesAt? }
// kind "timer" exige closesAt; con ella en el pasado el tema
// nace cerrado (bloquea subidas hasta que el owner la edite).
export async function createTopic(req, res) {
  const { wallId } = req.params;
  if (!validId(wallId)) return res.status(400).json({ error: 'ID inválido' });

  const wall = await Wall.findById(wallId);
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });
  if (!isOwner(wall, userId(req))) {
    return res.status(403).json({ error: 'Solo el dueño puede crear temas' });
  }

  const { title, kind, closesAt } = req.body;
  if (kind === 'timer' && !closesAt) {
    return res
      .status(400)
      .json({ error: 'Un tema con temporizador requiere closesAt' });
  }

  const topic = await Topic.create({
    wall: wallId,
    title,
    kind,
    closesAt: kind === 'timer' ? new Date(closesAt) : null,
    createdBy: userId(req),
  });

  res.status(201).json({ topic: serializeTopic(topic) });
}

// GET /walls/:wallId/topics  (requiere token, miembro)
// Temas del muro con sus ítems incluidos (vista de panel lateral).
// Cada tema informa "closed" para que el frontend bloquee la UI.
export async function listTopics(req, res) {
  const { wallId } = req.params;
  if (!validId(wallId)) return res.status(400).json({ error: 'ID inválido' });

  if (!(await isWallMember(wallId, userId(req)))) {
    return res.status(403).json({ error: 'No eres miembro de este muro' });
  }

  const topics = await Topic.find({ wall: wallId }).sort({ createdAt: 1 });
  const items = await TopicItem.find({ wall: wallId })
    .sort({ createdAt: -1 })
    .populate('author', 'name lastName');

  const byTopic = new Map();
  for (const item of items) {
    const key = item.topic.toString();
    if (!byTopic.has(key)) byTopic.set(key, []);
    byTopic.get(key).push(item);
  }

  res.json({
    topics: topics.map((t) => ({
      ...serializeTopic(t),
      items: (byTopic.get(t.id) ?? []).map(serializeItem),
    })),
  });
}

// PATCH /walls/:wallId/topics/:topicId  (requiere token, solo owner)
// Edita título, kind o temporizador. Extender closesAt a futuro
// reabre un tema vencido.
export async function updateTopic(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall, topic } = ctx;

  if (!isOwner(wall, userId(req))) {
    return res.status(403).json({ error: 'Solo el dueño puede editar temas' });
  }

  const { title, kind, closesAt } = req.body;
  if (title !== undefined) topic.title = title;
  if (kind !== undefined) topic.kind = kind;
  if (closesAt !== undefined) {
    topic.closesAt = closesAt === null ? null : new Date(closesAt);
  }
  if (topic.kind === 'normal') topic.closesAt = null;
  if (topic.kind === 'timer' && !topic.closesAt) {
    return res
      .status(400)
      .json({ error: 'Un tema con temporizador requiere closesAt' });
  }

  await topic.save();
  res.json({ topic: serializeTopic(topic) });
}

// DELETE /walls/:wallId/topics/:topicId  (requiere token, solo owner)
// Borra el tema, sus ítems y los objetos de R2 asociados.
export async function deleteTopic(req, res) {
  const ctx = await loadWallTopic(req, res);
  if (!ctx) return;
  const { wall, topic } = ctx;

  if (!isOwner(wall, userId(req))) {
    return res.status(403).json({ error: 'Solo el dueño puede eliminar temas' });
  }

  const items = await TopicItem.find({ topic: topic._id, type: 'file' }).select('fileKey');
  // Best effort: un objeto ya inexistente no debe frenar el borrado.
  await Promise.allSettled(items.map((i) => deleteObject(i.fileKey)));

  await TopicItem.deleteMany({ topic: topic._id });
  await topic.deleteOne();

  res.status(204).end();
}

// POST /walls/:wallId/manage  (requiere token, solo owner)
// Botón "Activar gestión": abre la ventana de 15 minutos en la que
// cada miembro puede renombrar/eliminar solo SUS ítems. No se
// puede reactivar mientras siga vigente (el botón se rehabilita
// solo cuando expira el ciclo).
export async function activateManageWindow(req, res) {
  // Montado en wall.routes.js como /:id/manage y usable también
  // bajo /walls/:wallId/... — acepta ambos nombres de parámetro.
  const wallId = req.params.wallId ?? req.params.id;
  if (!validId(wallId)) return res.status(400).json({ error: 'ID inválido' });

  const wall = await Wall.findById(wallId);
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });
  if (!isOwner(wall, userId(req))) {
    return res.status(403).json({ error: 'Solo el dueño puede activar la gestión' });
  }
  if (memberEditActive(wall)) {
    return res.status(409).json({
      error: 'La ventana de gestión ya está activa',
      memberEditUntil: wall.memberEditUntil,
    });
  }

  wall.memberEditUntil = new Date(Date.now() + 15 * 60 * 1000);
  await wall.save();

  res.json({ memberEditUntil: wall.memberEditUntil });
}

// Serialización compartida: agrega flags calculados que la UI
// necesita sin rehacer la lógica de fechas en el cliente.
export function serializeTopic(topic) {
  const json = topic.toJSON();
  json.closed = isTopicClosed(topic);
  return json;
}

export function serializeItem(item) {
  return item.toJSON();
}
