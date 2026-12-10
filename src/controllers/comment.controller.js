import mongoose from 'mongoose';
import { Comment } from '../models/comment.model.js';
import { CommentReaction } from '../models/commentReaction.model.js';
import { Post } from '../models/post.model.js';
import {
  broadcastCommentDelete,
  broadcastCommentUpdate,
  broadcastNewComment,
} from '../realtime.js';
import { canAccessPost } from '../utils/wallAccess.js';
import { notify } from '../utils/notify.js';
import { withinDeleteWindow } from '../utils/deleteWindow.js';
import { attachReactionCounts } from './commentReaction.controller.js';
import { olderThanCursor, parseLimit } from '../utils/pagination.js';

const validId = (value) => mongoose.isValidObjectId(value);

// GET /api-backend/posts/:postId/comments  (público, salvo posts de muro)
// Paginación cursor-based para "cargar más comentarios":
//   ?limit=5              → los 5 comentarios más recientes
//   ?limit=5&cursor=<id>  → los 5 anteriores a ese comentario
// Responde { comments, nextCursor }: nextCursor es null cuando no hay más.
// La ruta usa optionalAuth: si el post pertenece a un muro se exige
// sesión + membresía; los posts públicos se leen sin token.
export async function listComments(req, res) {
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

  const limit = parseLimit(req.query.limit, { defaultValue: 5 });
  const filter = { post: postId };

  if (req.query.cursor) {
    const { cursor } = req.query;
    if (!validId(cursor)) return res.status(400).json({ error: 'Cursor inválido' });
    const cursorComment = await Comment.findById(cursor).select('createdAt');
    if (!cursorComment) return res.status(404).json({ error: 'Cursor no encontrado' });
    Object.assign(filter, olderThanCursor(cursorComment.createdAt, cursor));
  }

  const docs = await Comment.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('author', 'name');

  const hasMore = docs.length > limit;
  const comments = docs.slice(0, limit);
  const nextCursor = hasMore ? comments[comments.length - 1].id : null;

  res.json({ comments: await attachReactionCounts(comments), nextCursor });
}

// POST /api-backend/posts/:postId/comments  (requiere token)
// Body: { "content": "Mi comentario" }
// El autor se toma del token (ya no hay comentarios anónimos).
// En posts de muro se exige ser miembro del muro.
export async function createComment(req, res) {
  const { postId } = req.params;
  if (!validId(postId)) return res.status(400).json({ error: 'ID de post inválido' });

  const post = await Post.findById(postId).select('wall author');
  if (!post) return res.status(404).json({ error: 'Post no encontrado' });

  if (post.wall && !(await canAccessPost(post, req.user.sub))) {
    return res.status(403).json({ error: 'No eres miembro del muro de este post' });
  }

  const { content } = req.body;

  const comment = await Comment.create({
    post: postId,
    content,
    author: req.user.sub,
  });
  await comment.populate('author', 'name');

  // Aviso en vivo: los sockets que ven el post agregan el comentario
  // (e incrementan commentsCount) sin refetch.
  broadcastNewComment(comment, post);

  // Notificación al autor del post (no-bloqueante).
  notify({
    recipient: post.author,
    actor: req.user.sub,
    type: 'comment:on-post',
    post: post.id,
    comment: comment.id,
  }).catch((err) => console.error(`notify comment:on-post: ${err.message}`));

  res.status(201).json({ comment });
}

// PUT /api-backend/comments/:id  (requiere token, solo el autor)
// Edita el contenido del comentario (sin límite de tiempo).
export async function updateComment(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const comment = await Comment.findById(id);
  if (!comment) return res.status(404).json({ error: 'Comentario no encontrado' });

  if (!comment.author || comment.author.toString() !== req.user.sub) {
    return res.status(403).json({ error: 'Solo el autor puede editar este comentario' });
  }

  comment.content = req.body.content;
  await comment.save();
  await comment.populate('author', 'name');

  // El post solo se usa para el scope del evento (público vs muro).
  const post = await Post.findById(comment.post).select('wall');
  broadcastCommentUpdate(comment, post);

  res.json({ comment });
}

// DELETE /api-backend/comments/:id  (requiere token, solo el autor)
// Solo dentro de la ventana de 5 minutos desde su creación.
export async function deleteComment(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const comment = await Comment.findById(id);
  if (!comment) return res.status(404).json({ error: 'Comentario no encontrado' });

  if (!comment.author) {
    return res.status(403).json({ error: 'Los comentarios anónimos no se pueden eliminar' });
  }
  if (comment.author.toString() !== req.user.sub) {
    return res.status(403).json({ error: 'Solo el autor puede eliminar este comentario' });
  }
  if (!withinDeleteWindow(comment.createdAt)) {
    return res.status(403).json({
      error: 'Ya pasó la ventana de 5 minutos para eliminar este comentario',
    });
  }

  // El post solo se usa para el scope del evento (público vs muro).
  const post = await Post.findById(comment.post).select('wall');

  broadcastCommentDelete(comment, post);
  await comment.deleteOne();

  // MongoDB no tiene ON DELETE CASCADE: borrar las reacciones del comentario
  await CommentReaction.deleteMany({ comment: id });

  res.status(204).send();
}
