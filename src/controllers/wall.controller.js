import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Post } from '../models/post.model.js';
import { Wall } from '../models/wall.model.js';
import { refreshUserWalls, refreshWallSockets } from '../realtime.js';
import { isWallMember } from '../utils/wallAccess.js';
import { olderThanCursor, parseLimit } from '../utils/pagination.js';
import { withCounts } from './post.controller.js';

const validId = (value) => mongoose.isValidObjectId(value);
const userId = (req) => req.user.sub;

// Alfabeto sin caracteres ambiguos (sin 0/O, 1/I/L) para que el
// código sea fácil de dictar y de tipear en clase.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

function generateCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

// Genera un código único: si choca con uno existente, reintenta.
async function uniqueInviteCode() {
  for (;;) {
    const code = generateCode();
    if (!(await Wall.exists({ inviteCode: code }))) return code;
  }
}

// Agrega a cada muro el total de publicaciones (postsCount) con una
// sola consulta agregada. Acepta un muro o un array de muros y
// devuelve el mismo tipo que recibió.
async function withPostsCount(walls) {
  const list = Array.isArray(walls) ? walls : [walls];
  const rows = await Post.aggregate([
    { $match: { wall: { $in: list.map((w) => w._id) } } },
    { $group: { _id: '$wall', total: { $sum: 1 } } },
  ]);
  const map = new Map(rows.map((r) => [r._id.toString(), r.total]));
  const attach = (w) => ({ ...w.toJSON(), postsCount: map.get(w.id) ?? 0 });
  return Array.isArray(walls) ? walls.map(attach) : attach(list[0]);
}

// POST /api-backend/walls  (requiere token)
// Crea un muro de clase. El creador queda como owner y primer miembro.
// La API genera el código de invitación de 6 caracteres.
export async function createWall(req, res) {
  const { name } = req.body;

  const wall = await Wall.create({
    name,
    inviteCode: await uniqueInviteCode(),
    owner: userId(req),
    members: [userId(req)],
  });

  // Si el creador tiene un socket abierto, su lista de muros
  // debe incluir el nuevo muro para recibir sus posts en vivo.
  await refreshUserWalls(userId(req));

  res.status(201).json({
    wall: await withPostsCount(await wall.populate(['owner', 'members'], 'name')),
  });
}

// GET /api-backend/walls/mine  (requiere token)
// "Mi Mural de clase": separa los muros que YO creé en activos
// (owned) y archivados (archived = ocultos), más los que me UNÍ
// con código (joined). Los muros ocultos solo le aparecen al owner
// en archived — para el resto no existen.
export async function listMyWalls(req, res) {
  const me = userId(req);

  const [owned, archived, joined] = await Promise.all([
    Wall.find({ owner: me, hidden: { $ne: true } }).sort({ createdAt: -1 }),
    Wall.find({ owner: me, hidden: true }).sort({ createdAt: -1 }),
    Wall.find({ members: me, owner: { $ne: me }, hidden: { $ne: true } })
      .sort({ createdAt: -1 }),
  ]);

  res.json({
    owned: await withPostsCount(owned),
    archived: await withPostsCount(archived),
    joined: await withPostsCount(joined),
  });
}

// POST /api-backend/walls/join  (requiere token)
// Body: { "code": "A3F9K2" } — se une al muro con ese código.
export async function joinWall(req, res) {
  const code = req.body.code.trim().toUpperCase();

  const wall = await Wall.findOne({ inviteCode: code });
  // Mismo mensaje para "no existe" y "oculto": no revelamos
  // la existencia de muros ocultos a quien no es miembro.
  if (!wall || wall.hidden) {
    return res.status(404).json({ error: 'Código inválido o muro no disponible' });
  }

  if (wall.members.some((m) => m.toString() === userId(req))) {
    return res.status(409).json({ error: 'Ya eres miembro de este muro' });
  }

  wall.members.push(userId(req));
  await wall.save();

  // Sus sockets abiertos empiezan a recibir los posts del muro
  // sin necesidad de reconectar.
  await refreshUserWalls(userId(req));

  res.json({
    wall: await withPostsCount(await wall.populate(['owner', 'members'], 'name')),
  });
}

// POST /api-backend/walls/:id/leave  (requiere token, miembro)
// El usuario abandona el muro. El owner NO puede abandonar el suyo:
// es su muro, para "cerrarlo" usa hide (o borra su contenido).
export async function leaveWall(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const wall = await Wall.findById(id);
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });

  if (wall.owner.toString() === userId(req)) {
    return res.status(400).json({ error: 'El dueño no puede abandonar su propio muro' });
  }

  if (!wall.members.some((m) => m.toString() === userId(req))) {
    return res.status(404).json({ error: 'No eres miembro de este muro' });
  }

  wall.members = wall.members.filter((m) => m.toString() !== userId(req));
  await wall.save();

  // Sus sockets abiertos dejan de recibir eventos del muro al instante.
  await refreshUserWalls(userId(req));

  res.json({
    wall: await withPostsCount(await wall.populate(['owner', 'members'], 'name')),
  });
}

// DELETE /api-backend/walls/:id/members/:userId  (requiere token, solo owner)
// Expulsa a un miembro del muro (ej: alumno que no corresponde al curso).
export async function removeMember(req, res) {
  const { id, userId: memberId } = req.params;
  if (!validId(id) || !validId(memberId)) {
    return res.status(400).json({ error: 'ID inválido' });
  }

  const wall = await Wall.findById(id);
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });
  if (wall.owner.toString() !== userId(req)) {
    return res.status(403).json({ error: 'Solo el dueño puede quitar miembros' });
  }
  if (memberId === userId(req)) {
    return res.status(400).json({ error: 'El dueño no puede quitarse a sí mismo' });
  }
  if (!wall.members.some((m) => m.toString() === memberId)) {
    return res.status(404).json({ error: 'Ese usuario no es miembro del muro' });
  }

  wall.members = wall.members.filter((m) => m.toString() !== memberId);
  await wall.save();

  // Los sockets del expulsado dejan de recibir eventos del muro al instante.
  await refreshUserWalls(memberId);

  res.json({
    wall: await withPostsCount(await wall.populate(['owner', 'members'], 'name')),
  });
}

// GET /api-backend/walls/:id  (requiere token, solo miembros)
export async function getWall(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const wall = await Wall.findById(id).populate(['owner', 'members'], 'name');
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });

  if (!(await isWallMember(id, userId(req)))) {
    return res.status(403).json({ error: 'No eres miembro de este muro' });
  }

  res.json({ wall: await withPostsCount(wall) });
}

// GET /api-backend/walls/:id/posts  (requiere token, solo miembros)
// Posts del muro con la MISMA paginación cursor-based del feed global.
export async function listWallPosts(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const wall = await Wall.findById(id);
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });

  if (!(await isWallMember(id, userId(req)))) {
    return res.status(403).json({ error: 'No eres miembro de este muro' });
  }

  const limit = parseLimit(req.query.limit);
  const filter = { wall: id };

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

// GET /api-backend/walls/feed  (requiere token)
// "Mi mural": feed agregado con TODOS los posts de los muros
// visibles para mí (los que creé + los que me uní, excluyendo
// ocultos). Misma paginación cursor-based.
export async function wallFeed(req, res) {
  const wallIds = await Wall.find({
    $or: [{ owner: userId(req) }, { members: userId(req) }],
    hidden: { $ne: true },
  }).distinct('_id');

  if (wallIds.length === 0) {
    return res.json({ posts: [], nextCursor: null });
  }

  const limit = parseLimit(req.query.limit);
  const filter = { wall: { $in: wallIds } };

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

// POST /api-backend/walls/:id/hide  (requiere token, solo owner)
// Oculta el muro: deja de aparecer en "Mi mural" de los miembros
// y en el feed agregado. El owner lo sigue viendo en /walls/mine.
export async function hideWall(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const wall = await Wall.findById(id);
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });
  if (wall.owner.toString() !== userId(req)) {
    return res.status(403).json({ error: 'Solo el dueño puede ocultar este muro' });
  }

  wall.hidden = true;
  await wall.save();

  // Los miembros conectados dejan de recibir posts de este muro.
  await refreshWallSockets(wall);

  res.json({
    wall: await withPostsCount(await wall.populate(['owner', 'members'], 'name')),
  });
}

// POST /api-backend/walls/:id/unhide  (requiere token, solo owner)
export async function unhideWall(req, res) {
  const { id } = req.params;
  if (!validId(id)) return res.status(400).json({ error: 'ID inválido' });

  const wall = await Wall.findById(id);
  if (!wall) return res.status(404).json({ error: 'Muro no encontrado' });
  if (wall.owner.toString() !== userId(req)) {
    return res.status(403).json({ error: 'Solo el dueño puede mostrar este muro' });
  }

  wall.hidden = false;
  await wall.save();

  // Los miembros conectados vuelven a recibir posts de este muro.
  await refreshWallSockets(wall);

  res.json({
    wall: await withPostsCount(await wall.populate(['owner', 'members'], 'name')),
  });
}
