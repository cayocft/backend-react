import mongoose from 'mongoose';
import { Post } from '../models/post.model.js';
import { User } from '../models/user.model.js';
import { notify } from '../utils/notify.js';

const validId = (value) => mongoose.isValidObjectId(value);

// GET /api-backend/users  (público, más recientes primero)
// No expone email ni RUT: solo datos públicos del perfil.
export async function listUsers(req, res) {
  const result = await User.find()
    .select('name lastName createdAt')
    .sort({ createdAt: -1 });
  res.json({ users: result });
}

// GET /api-backend/users/search?q=<texto>  (requiere token)
// Busca "amigos" por nombre, apellido o email (match parcial,
// case-insensitive). La respuesta NUNCA incluye email ni RUT:
// solo { id, name, lastName }.
export async function searchUsers(req, res) {
  const q = (req.query.q ?? '').trim();
  if (q.length < 2) {
    return res.status(400).json({ error: 'La búsqueda debe tener al menos 2 caracteres' });
  }

  // Cada palabra del término debe coincidir con nombre, apellido O
  // email → "Juan Perez" encuentra a quien tiene name=Juan,
  // lastName=Perez.
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const terms = q.split(/\s+/).map(escape);
  const filter = {
    _id: { $ne: req.user.sub },
    $and: terms.map((t) => ({
      $or: [
        { name: { $regex: t, $options: 'i' } },
        { lastName: { $regex: t, $options: 'i' } },
        { email: { $regex: t, $options: 'i' } },
      ],
    })),
  };

  const users = await User.find(filter).select('name lastName').limit(20);
  res.json({ users });
}

// GET /api-backend/users/:id  (público, incluye sus posts)
// En MongoDB no hay JOIN: se hacen dos consultas y se combinan,
// o se usa populate sobre la referencia inversa.
export async function getUser(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

  // Solo posts públicos: los que escribió dentro de muros de clase
  // son privados de ese muro y no deben verse en el perfil público.
  const posts = await Post.find({ author: id, wall: null })
    .sort({ createdAt: -1 })
    .select('title content createdAt');

  // Email y RUT no se exponen en el perfil público.
  const { email: _email, rut: _rut, ...publicUser } = user.toJSON();
  res.json({
    user: {
      ...publicUser,
      followersCount: user.followers.length,
      followingCount: user.following.length,
      posts,
    },
  });
}

// POST /api-backend/users/:id/follow  (requiere token)
// Sigo al usuario :id → él gana un follower, yo gano un following.
export async function followUser(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });
  if (id === req.user.sub) {
    return res.status(400).json({ error: 'No puedes seguirte a ti mismo' });
  }

  const target = await User.findById(id).select('name lastName followers');
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado' });

  if (target.followers.some((f) => f.toString() === req.user.sub)) {
    return res.status(409).json({ error: 'Ya sigues a este usuario' });
  }

  await Promise.all([
    User.findByIdAndUpdate(req.user.sub, { $addToSet: { following: id } }),
    User.findByIdAndUpdate(id, { $addToSet: { followers: req.user.sub } }),
  ]);

  // Notificación al usuario seguido (no-bloqueante).
  notify({ recipient: id, actor: req.user.sub, type: 'follow' })
    .catch((err) => console.error(`notify follow: ${err.message}`));

  res.json({ following: true, followersCount: target.followers.length + 1 });
}

// DELETE /api-backend/users/:id/follow  (requiere token)
// Dejo de seguir al usuario :id.
export async function unfollowUser(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const target = await User.findById(id).select('followers');
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado' });

  if (!target.followers.some((f) => f.toString() === req.user.sub)) {
    return res.status(409).json({ error: 'No sigues a este usuario' });
  }

  await Promise.all([
    User.findByIdAndUpdate(req.user.sub, { $pull: { following: id } }),
    User.findByIdAndUpdate(id, { $pull: { followers: req.user.sub } }),
  ]);

  res.json({ following: false, followersCount: target.followers.length - 1 });
}

// GET /api-backend/users/me/following  (requiere token)
// Mis "amigos": la lista de usuarios que YO sigo. Solo el propio
// usuario autenticado puede verla.
export async function listFollowing(req, res) {
  const me = await User.findById(req.user.sub).populate('following', 'name lastName');
  res.json({ following: me.following ?? [] });
}

// GET /api-backend/users/me/followers  (requiere token)
// Quiénes ME siguen a mí. Solo el propio usuario autenticado.
export async function listFollowers(req, res) {
  const me = await User.findById(req.user.sub).populate('followers', 'name lastName');
  res.json({ followers: me.followers ?? [] });
}
