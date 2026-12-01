import mongoose from 'mongoose';
import { Comment } from '../models/comment.model.js';
import { CommentReaction } from '../models/commentReaction.model.js';
import { Post } from '../models/post.model.js';
import { Reaction } from '../models/reaction.model.js';
import { Wall } from '../models/wall.model.js';
import { broadcastNewPost, broadcastPostDelete, broadcastPostUpdate } from '../realtime.js';
import { attachReactionCounts } from './commentReaction.controller.js';
import { isWallMember, canAccessPost } from '../utils/wallAccess.js';
import { withinDeleteWindow } from '../utils/deleteWindow.js';
import { olderThanCursor, parseLimit } from '../utils/pagination.js';

const validId = (value) => mongoose.isValidObjectId(value);

// Agrega a cada post el conteo de reacciones por tipo
// (reactions: { like: 3 }) y el total de comentarios (commentsCount).
// Equivale al GROUP BY de SQL usando aggregation pipelines de Mongo.
// Exportada porque wall.controller la reutiliza para los posts de muros.
export async function withCounts(postList) {
  const [reactionRows, commentRows] = await Promise.all([
    Reaction.aggregate([
      { $group: { _id: { post: '$post', type: '$type' }, total: { $sum: 1 } } },
    ]),
    Comment.aggregate([{ $group: { _id: '$post', total: { $sum: 1 } } }]),
  ]);

  // postId (string) → { tipo: total }
  const reactionMap = new Map();
  for (const { _id, total } of reactionRows) {
    const key = _id.post.toString();
    reactionMap.set(key, { ...reactionMap.get(key), [_id.type]: total });
  }
  // postId (string) → total
  const commentMap = new Map(commentRows.map((r) => [r._id.toString(), r.total]));

  return postList.map((post) => {
    const p = post.toJSON();
    return {
      ...p,
      reactions: reactionMap.get(p.id) ?? {},
      commentsCount: commentMap.get(p.id) ?? 0,
    };
  });
}

// GET /api-backend/posts  (público, más recientes primero)
// Feed GLOBAL: solo publicaciones públicas (wall: null). Los posts
// de muros de clase no aparecen aquí; se ven en /walls/feed y
// /walls/:id/posts (ver documentacion-mi-mural.md).
// Paginación cursor-based para infinite scroll:
//   ?limit=10            → primeros 10 posts
//   ?limit=10&cursor=<id> → los 10 posts más antiguos que ese post
// Responde { posts, nextCursor }: nextCursor es null cuando no hay más.
export async function listPosts(req, res) {
  const limit = parseLimit(req.query.limit);
  const filter = { wall: null };

  if (req.query.cursor) {
    const { cursor } = req.query;
    if (!validId(cursor)) return res.status(400).json({ error: 'Cursor inválido' });
    const cursorPost = await Post.findById(cursor).select('createdAt');
    if (!cursorPost) return res.status(404).json({ error: 'Cursor no encontrado' });
    Object.assign(filter, olderThanCursor(cursorPost.createdAt, cursor));
  }

  const docs = await Post.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('author', 'name');

  const hasMore = docs.length > limit;
  const posts = docs.slice(0, limit);
  const nextCursor = hasMore ? posts[posts.length - 1].id : null;

  res.json({ posts: await withCounts(posts), nextCursor });
}

// GET /api-backend/posts/mine  (requiere token)
// "Mis publicaciones": los posts PÚBLICOS que escribí en el muro
// global (wall: null), cada uno con sus comentarios y reacciones
// embebidos. Los posts que publiqué dentro de muros privados NO
// aparecen aquí: solo se ven dentro de su muro.
// Sirve para la vista "Mi actividad" del usuario (botón dentro de
// Mi Mural). Paginación cursor-based igual que el feed global.
// La ruta se registra ANTES de /:id para que 'mine' no se tome como id.
export async function listMyPosts(req, res) {
  const limit = parseLimit(req.query.limit);
  const filter = { author: req.user.sub, wall: null };

  if (req.query.cursor) {
    const { cursor } = req.query;
    if (!validId(cursor)) return res.status(400).json({ error: 'Cursor inválido' });
    const cursorPost = await Post.findById(cursor).select('createdAt');
    if (!cursorPost) return res.status(404).json({ error: 'Cursor no encontrado' });
    Object.assign(filter, olderThanCursor(cursorPost.createdAt, cursor));
  }

  const docs = await Post.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('author', 'name')
    .populate('wall', 'name');

  const hasMore = docs.length > limit;
  const posts = docs.slice(0, limit);
  const nextCursor = hasMore ? posts[posts.length - 1].id : null;

  // Comentarios y reacciones de los posts de ESTA página, en dos
  // consultas agrupadas (no una por post).
  const postIds = posts.map((p) => p._id);
  const [commentDocs, reactionDocs] = await Promise.all([
    Comment.find({ post: { $in: postIds } })
      .sort({ createdAt: -1, _id: -1 })
      .populate('author', 'name'),
    Reaction.find({ post: { $in: postIds } })
      .sort({ createdAt: -1, _id: -1 })
      .populate('user', 'name'),
  ]);

  // Comentarios con su conteo de reacciones (una query agregada),
  // luego agrupados por post.
  const commentsWithCounts = await attachReactionCounts(commentDocs);
  const commentsByPost = new Map();
  for (const c of commentsWithCounts) {
    const key = c.post.toString();
    if (!commentsByPost.has(key)) commentsByPost.set(key, []);
    commentsByPost.get(key).push(c);
  }
  const reactionsByPost = new Map();
  for (const r of reactionDocs) {
    const key = r.post.toString();
    if (!reactionsByPost.has(key)) reactionsByPost.set(key, []);
    reactionsByPost.get(key).push(r);
  }

  const result = (await withCounts(posts)).map((post) => ({
    ...post,
    comments: commentsByPost.get(post.id) ?? [],
    reactionsDetail: reactionsByPost.get(post.id) ?? [],
  }));

  res.json({ posts: result, nextCursor });
}

// GET /api-backend/posts/:id  (público, salvo posts de muro)
// Devuelve el post completo: conteos (reactions, commentsCount) +
// el detalle de comentarios y reacciones.
// Si el post pertenece a un muro, se exige sesión + membresía
// (la ruta usa optionalAuth: sin token → 401, sin ser miembro → 403).
export async function getPost(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const post = await Post.findById(id).populate('author', 'name');
  if (!post) return res.status(404).json({ error: 'Post no encontrado' });

  if (post.wall && !(await canAccessPost(post, req.user?.sub))) {
    return res.status(req.user ? 403 : 401).json({
      error: req.user
        ? 'No eres miembro del muro de este post'
        : 'Este post pertenece a un muro: inicia sesión',
    });
  }

  // Los comentarios van paginados (preview): el frontend usa
  // GET /posts/:postId/comments?cursor=<id del último> para "cargar más".
  const commentsLimit = parseLimit(req.query.commentsLimit, {
    defaultValue: 10,
    max: 50,
  });

  const [commentDocs, reactionsDetail] = await Promise.all([
    Comment.find({ post: id })
      .sort({ createdAt: -1, _id: -1 })
      .limit(commentsLimit)
      .populate('author', 'name'),
    Reaction.find({ post: id }).sort({ createdAt: -1 }).populate('user', 'name'),
  ]);

  const [[postWithCounts], comments] = await Promise.all([
    withCounts([post]),
    attachReactionCounts(commentDocs),
  ]);

  res.json({ post: { ...postWithCounts, comments, reactionsDetail } });
}

// POST /api-backend/posts  (requiere token)
// Body: { title, content, wallId? } — sin wallId el post es público
// (aparece en el feed global). Con wallId se publica dentro del
// muro: solo miembros pueden hacerlo.
export async function createPost(req, res) {
  const { title, content, wallId } = req.body;
  let wall = null;

  if (wallId != null) {
    if (!validId(wallId)) return res.status(400).json({ error: 'ID de muro inválido' });
    wall = await Wall.findById(wallId);
    if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });
    if (wall.hidden) {
      return res.status(403).json({ error: 'Este muro está oculto y no admite publicaciones' });
    }
    if (!(await isWallMember(wallId, req.user.sub))) {
      return res.status(403).json({ error: 'No eres miembro de este muro' });
    }
  }

  const post = await Post.create({ title, content, author: req.user.sub, wall: wall?.id ?? null });
  await post.populate('author', 'name');

  // Tiempo real: avisa a los conectados que pueden ver el post
  // (todos si es público, solo miembros si es de un muro).
  broadcastNewPost(post);

  res.status(201).json({ post });
}

// PUT /api-backend/posts/:id  (requiere token, solo el autor)
export async function updatePost(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const post = await Post.findById(id);
  if (!post) return res.status(404).json({ error: 'Post no encontrado' });

  // author es ObjectId: se compara como string con el sub del token
  if (post.author.toString() !== req.user.sub) {
    return res.status(403).json({ error: 'Solo el autor puede editar este post' });
  }

  const updated = await Post.findByIdAndUpdate(id, req.body, {
    returnDocument: 'after',
  }).populate('author', 'name');

  broadcastPostUpdate(updated);

  res.json({ post: updated });
}

// DELETE /api-backend/posts/:id  (requiere token, solo el autor)
export async function deletePost(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const post = await Post.findById(id);
  if (!post) return res.status(404).json({ error: 'Post no encontrado' });

  if (post.author.toString() !== req.user.sub) {
    return res.status(403).json({ error: 'Solo el autor puede eliminar este post' });
  }
  if (!withinDeleteWindow(post.createdAt)) {
    return res.status(403).json({
      error: 'Ya pasó la ventana de 5 minutos para eliminar este post',
    });
  }

  // Se emite ANTES de borrar: el doc aún tiene el wall para
  // calcular a qué sockets les corresponde el evento.
  broadcastPostDelete(post);
  await post.deleteOne();

  // MongoDB no tiene ON DELETE CASCADE: hay que borrar
  // manualmente lo que depende del post (incluidas las
  // reacciones de sus comentarios).
  const commentIds = await Comment.find({ post: id }).distinct('_id');
  await CommentReaction.deleteMany({ comment: { $in: commentIds } });
  await Comment.deleteMany({ post: id });
  await Reaction.deleteMany({ post: id });

  res.status(204).send();
}
