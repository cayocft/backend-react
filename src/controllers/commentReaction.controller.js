import mongoose from 'mongoose';
import { Comment } from '../models/comment.model.js';
import { CommentReaction } from '../models/commentReaction.model.js';
import { scheduleCommentReactionCounts } from '../realtime.js';
import { canAccessPost, postOfComment } from '../utils/wallAccess.js';
import { notify } from '../utils/notify.js';

const validId = (value) => mongoose.isValidObjectId(value);

// Agrega a cada comentario el conteo de reacciones por tipo:
// attachReactionCounts([comment]) → comments con campo `reactions: {like: 2}`
// Se usa en listComments y en el detalle del post (getPost).
export async function attachReactionCounts(comments) {
  const rows = await CommentReaction.aggregate([
    { $match: { comment: { $in: comments.map((c) => c._id) } } },
    { $group: { _id: { comment: '$comment', type: '$type' }, total: { $sum: 1 } } },
  ]);

  const map = new Map(); // commentId → { tipo: total }
  for (const { _id, total } of rows) {
    const key = _id.comment.toString();
    map.set(key, { ...map.get(key), [_id.type]: total });
  }

  return comments.map((comment) => ({
    ...comment.toJSON(),
    reactions: map.get(comment.id) ?? {},
  }));
}

// Agrupa las reacciones de UN comentario por tipo.
// countReactions('<id>') → { like: 3, sad: 1 }
async function countReactions(commentId) {
  const rows = await CommentReaction.aggregate([
    { $match: { comment: new mongoose.Types.ObjectId(commentId) } },
    { $group: { _id: '$type', total: { $sum: 1 } } },
  ]);

  const counts = {};
  for (const row of rows) counts[row._id] = row.total;
  return counts;
}

// Verifica acceso al post del comentario (posts de muro = solo miembros).
// Devuelve true/false; el caller decide el código de error.
async function canAccessComment(commentId, userId) {
  const post = await postOfComment(commentId);
  if (!post) return false;
  return canAccessPost(post, userId);
}

// GET /api-backend/comments/:commentId/reactions  (público, salvo muros)
// Devuelve el conteo por tipo + el detalle de cada reacción.
// La ruta usa optionalAuth: comentarios de posts de muro exigen
// sesión + membresía.
export async function listCommentReactions(req, res) {
  const { commentId } = req.params;
  if (!validId(commentId)) return res.status(400).json({ error: 'ID de comentario inválido' });

  if (!(await Comment.exists({ _id: commentId }))) {
    return res.status(404).json({ error: 'Comentario no encontrado' });
  }

  if (!(await canAccessComment(commentId, req.user?.sub))) {
    return res.status(req.user ? 403 : 401).json({
      error: req.user
        ? 'No eres miembro del muro de este comentario'
        : 'Este comentario pertenece a un muro: inicia sesión',
    });
  }

  const reactions = await CommentReaction.find({ comment: commentId })
    .sort({ createdAt: -1 })
    .populate('user', 'name');

  res.json({ counts: await countReactions(commentId), reactions });
}

// POST /api-backend/comments/:commentId/reactions  (requiere token)
// Body: { "type": "like" }
// El usuario se toma del token (ya no hay reacciones anónimas).
// En comentarios de posts de muro se exige ser miembro.
export async function createCommentReaction(req, res) {
  const { commentId } = req.params;
  if (!validId(commentId)) return res.status(400).json({ error: 'ID de comentario inválido' });

  // postOfComment resuelve comentario + post en una pasada: cubre el
  // 404 del comentario y el chequeo de muro, y además deja el post
  // disponible para el scope del evento en vivo.
  const post = await postOfComment(commentId);
  if (!post) return res.status(404).json({ error: 'Comentario no encontrado' });

  if (!(await canAccessPost(post, req.user.sub))) {
    return res.status(403).json({ error: 'No eres miembro del muro de este comentario' });
  }

  const { type } = req.body;
  const userId = req.user.sub;

  // Un usuario no puede repetir el MISMO tipo en el MISMO comentario
  // (pero sí puede usar tipos distintos, ej. like + sad).
  if (await CommentReaction.exists({ comment: commentId, user: userId, type })) {
    return res.status(409).json({ error: 'Ya reaccionaste a este comentario con este tipo' });
  }

  const reaction = await CommentReaction.create({
    comment: commentId,
    type,
    user: userId,
  });
  await reaction.populate('user', 'name');

  // Aviso en vivo con el conteo agregado (debounced).
  scheduleCommentReactionCounts(commentId, post.id, post.wall);

  // Notificación al autor del comentario (no-bloqueante).
  const target = await Comment.findById(commentId).select('author');
  notify({
    recipient: target?.author,
    actor: userId,
    type: 'reaction:on-comment',
    reaction: type,
    post: post.id,
    comment: commentId,
  }).catch((err) => console.error(`notify reaction:on-comment: ${err.message}`));

  // Devolvemos el conteo actualizado para que el frontend
  // no tenga que hacer otra petición.
  res.status(201).json({ reaction, counts: await countReactions(commentId) });
}

// DELETE /api-backend/comment-reactions/:id  (requiere token, solo el autor)
export async function deleteCommentReaction(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const reaction = await CommentReaction.findById(id);
  if (!reaction) return res.status(404).json({ error: 'Reacción no encontrada' });

  if (!reaction.user) {
    return res.status(403).json({ error: 'Las reacciones anónimas no se pueden eliminar' });
  }
  if (reaction.user.toString() !== req.user.sub) {
    return res.status(403).json({ error: 'Solo el autor puede eliminar esta reacción' });
  }

  // Resuelve el post del comentario para el scope del evento.
  const post = await postOfComment(reaction.comment);

  await reaction.deleteOne();
  scheduleCommentReactionCounts(reaction.comment, post?.id ?? null, post?.wall ?? null);
  res.status(204).send();
}
