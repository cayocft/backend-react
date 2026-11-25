import { Comment } from '../models/comment.model.js';
import { Post } from '../models/post.model.js';
import { Wall } from '../models/wall.model.js';

// Utilidades de acceso a contenido de muros de clase.
// Regla: un post SIN muro (wall: null) es público para todos.
// Un post CON muro solo lo ven/comentan/reaccionan los miembros
// del muro (owner incluido). Si no hay sesión (userId null),
// el contenido de muro no es accesible.

// ¿El usuario es owner o miembro del muro?
export async function isWallMember(wallId, userId) {
  if (!userId) return false;
  const wall = await Wall.findById(wallId).select('owner members');
  if (!wall) return false;
  return (
    wall.owner.toString() === userId ||
    wall.members.some((m) => m.toString() === userId)
  );
}

// ¿El usuario puede ver un post? (público si no tiene muro)
export async function canAccessPost(post, userId) {
  if (!post.wall) return true;
  return isWallMember(post.wall, userId);
}

// Resuelve el post al que pertenece un comentario
// (necesario para comentarios de posts de muro).
export async function postOfComment(commentId) {
  const comment = await Comment.findById(commentId).select('post');
  if (!comment) return null;
  return Post.findById(comment.post).select('wall');
}
