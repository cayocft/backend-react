import { Topic } from '../models/topic.model.js';
import { Wall } from '../models/wall.model.js';
import { isWallMember } from './wallAccess.js';

// Reglas de negocio del panel de temas del muro:
// - Solo el owner crea temas y siempre puede gestionar todo.
// - Un tema "timer" con closesAt en el pasado está CERRADO:
//   bloquea subidas y también la gestión de miembros.
// - La ventana de gestión de miembros (memberEditUntil, 15 min)
//   la activa el owner y permite a cada miembro gestionar SOLO
//   los ítems que él mismo subió.

export const isOwner = (wall, userId) => wall.owner.toString() === userId;

export const isTopicClosed = (topic) =>
  topic.kind === 'timer' && !!topic.closesAt && topic.closesAt.getTime() <= Date.now();

export const memberEditActive = (wall) =>
  !!wall.memberEditUntil && wall.memberEditUntil.getTime() > Date.now();

// Carga muro + tema y verifica: existen, el tema pertenece al muro
// y el usuario es miembro. Devuelve { wall, topic } o responde y
// devuelve null (patrón early-return ya usado en wall.controller).
export async function loadWallTopic(req, res) {
  const { wallId, topicId } = req.params;
  const me = req.user.sub;

  const wall = await Wall.findById(wallId);
  if (!wall) {
    res.status(404).json({ error: 'Muro no encontrado' });
    return null;
  }
  if (!(await isWallMember(wallId, me))) {
    res.status(403).json({ error: 'No eres miembro de este muro' });
    return null;
  }

  const topic = await Topic.findOne({ _id: topicId, wall: wallId });
  if (!topic) {
    res.status(404).json({ error: 'Tema no encontrado' });
    return null;
  }

  return { wall, topic };
}

// ¿Puede este usuario renombrar/eliminar este ítem?
// - Owner: siempre (incluso con tema cerrado).
// - Miembro: solo si la ventana de gestión está activa, el tema
//   está abierto y el ítem lo subió él.
export function canManageItem(wall, topic, item, userId) {
  if (isOwner(wall, userId)) return true;
  return (
    memberEditActive(wall) &&
    !isTopicClosed(topic) &&
    item.author.toString() === userId
  );
}
