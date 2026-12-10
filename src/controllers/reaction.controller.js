import mongoose from 'mongoose';
import { Post } from '../models/post.model.js';
import { Reaction } from '../models/reaction.model.js';
import { schedulePostReactionCounts } from '../realtime.js';
import { canAccessPost } from '../utils/wallAccess.js';
import { notify } from '../utils/notify.js';

const validId = (value) => mongoose.isValidObjectId(value);

// Agrupa las reacciones de UN post por tipo.
// countReactions('<id>') → { like: 3, sad: 1 }
async function countReactions(postId) {
  const rows = await Reaction.aggregate([
    { $match: { post: new mongoose.Types.ObjectId(postId) } },
    { $group: { _id: '$type', total: { $sum: 1 } } },
  ]);

  const counts = {};
  for (const row of rows) counts[row._id] = row.total;
  return counts;
}

// GET /api-backend/posts/:postId/reactions  (público, salvo posts de muro)
// Devuelve el conteo por tipo + el detalle de cada reacción.
// La ruta usa optionalAuth: posts de muro exigen sesión + membresía.
export async function listReactions(req, res) {
  const { postId } = req.params;
  if (!validId(postId)) return res.status(400).json({ error: 'ID de post inválido' });

  const post = await Post.findById(postId).select('wall');
  if (!post) return res.status(404).json({ error: 'Post no encontrado' });

  if (post.wall && !(await canAccessPost(post, req.user?.sub))) {
    return res.status(req.user ? 403 : 401).json({
      error: req.user
        ? 'No eres miembro del muro de este post'
        : 'Este post pertenece a un muro: inicia sesión',
    });
  }

  const reactions = await Reaction.find({ post: postId })
    .sort({ createdAt: -1 })
    .populate('user', 'name');

  res.json({ counts: await countReactions(postId), reactions });
}

// POST /api-backend/posts/:postId/reactions  (requiere token)
// Body: { "type": "like" }
// El usuario se toma del token (ya no hay reacciones anónimas).
// En posts de muro se exige ser miembro. El autor SÍ puede
// reaccionar a su propio post.
export async function createReaction(req, res) {
  const { postId } = req.params;
  if (!validId(postId)) return res.status(400).json({ error: 'ID de post inválido' });

  const post = await Post.findById(postId).select('wall author');
  if (!post) return res.status(404).json({ error: 'Post no encontrado' });

  if (post.wall && !(await canAccessPost(post, req.user.sub))) {
    return res.status(403).json({ error: 'No eres miembro del muro de este post' });
  }

  const { type } = req.body;
  const userId = req.user.sub;

  // Un usuario no puede repetir el MISMO tipo en el MISMO post
  // (pero sí puede usar tipos distintos, ej. like + sad).
  if (await Reaction.exists({ post: postId, user: userId, type })) {
    return res.status(409).json({ error: 'Ya reaccionaste a este post con este tipo' });
  }

  const reaction = await Reaction.create({ post: postId, type, user: userId });
  await reaction.populate('user', 'name');

  // Aviso en vivo: los sockets reciben el conteo agregado (debounced)
  // y actualizan sus contadores sin refetch.
  schedulePostReactionCounts(postId, post.wall);

  // Notificación al autor del post (no-bloqueante).
  notify({
    recipient: post.author,
    actor: userId,
    type: 'reaction:on-post',
    reaction: type,
    post: postId,
  }).catch((err) => console.error(`notify reaction:on-post: ${err.message}`));

  // Devolvemos el conteo actualizado para que el frontend
  // no tenga que hacer otra petición.
  res.status(201).json({ reaction, counts: await countReactions(postId) });
}

// DELETE /api-backend/reactions/:id  (requiere token, solo el autor)
export async function deleteReaction(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const reaction = await Reaction.findById(id);
  if (!reaction) return res.status(404).json({ error: 'Reacción no encontrada' });

  if (!reaction.user) {
    return res.status(403).json({ error: 'Las reacciones anónimas no se pueden eliminar' });
  }
  if (reaction.user.toString() !== req.user.sub) {
    return res.status(403).json({ error: 'Solo el autor puede eliminar esta reacción' });
  }

  // Se necesita el post solo para saber el scope (público vs muro).
  const post = await Post.findById(reaction.post).select('wall');

  await reaction.deleteOne();
  schedulePostReactionCounts(reaction.post, post?.wall);
  res.status(204).send();
}
