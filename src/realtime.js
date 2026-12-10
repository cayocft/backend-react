import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { CommentReaction } from './models/commentReaction.model.js';
import { Reaction } from './models/reaction.model.js';
import { Wall } from './models/wall.model.js';

// Hub WebSocket de la API: una sola instancia comparte el mismo
// servidor HTTP de Express (en Render el tier gratuito tiene una
// sola instancia, así que el broadcast en memoria alcanza).
//
// Conexión:  ws(s)://<host><apiPrefix>/stream?token=<JWT>
// - Requiere token válido: sin sesión no hay canal de tiempo real.
// - Los browsers no pueden mandar el header Authorization en el
//   handshake WS, por eso el token viaja en el query param.
//
// Keepalive: el servidor envía {"type":"ping"} cada 30 s y el cliente
// debe responder {"type":"pong"}. Esto detecta sockets muertos Y
// cuenta como tráfico entrante, lo que evita que la instancia
// gratuita de Render se duerma mientras haya usuarios conectados.

const HEARTBEAT_MS = 30_000;

// Todos los sockets vivos (cada uno guarda userId, wallIds, isAlive)
const liveSockets = new Set();
// userId → Set de sockets de ese usuario (para refrescar sus muros)
const socketsByUser = new Map();

// Muros visibles del usuario: los que creó + los que se unió,
// excluyendo ocultos (misma regla que GET /walls/feed).
async function loadWallIds(userId) {
  const ids = await Wall.find({
    $or: [{ owner: userId }, { members: userId }],
    hidden: { $ne: true },
  }).distinct('_id');
  return new Set(ids.map(String));
}

function track(userId, ws) {
  liveSockets.add(ws);
  let set = socketsByUser.get(userId);
  if (!set) socketsByUser.set(userId, (set = new Set()));
  set.add(ws);
}

function untrack(userId, ws) {
  liveSockets.delete(ws);
  const set = socketsByUser.get(userId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) socketsByUser.delete(userId);
  }
}

// Relee los muros del usuario en sus sockets abiertos. Se llama
// cuando se une a un muro o crea uno, para que empiece a recibir
// sus posts sin necesidad de reconectar.
export async function refreshUserWalls(userId) {
  const set = socketsByUser.get(String(userId));
  if (!set?.size) return;
  const wallIds = await loadWallIds(String(userId));
  for (const ws of set) ws.wallIds = wallIds;
}

// Igual que refreshUserWalls pero para todos los miembros de un muro
// (usado al ocultar/mostrar un muro).
export async function refreshWallSockets(wall) {
  const ids = [wall.owner, ...wall.members].map(String);
  await Promise.all(ids.map(refreshUserWalls));
}

// Reparte el evento SOLO a quienes pueden ver el contenido:
// público (wallId null) → todos; de muro → solo miembros conectados.
function deliverEvent(wallId, event) {
  const raw = JSON.stringify({
    scope: wallId ? 'wall' : 'global',
    wallId,
    ...event,
  });

  for (const ws of liveSockets) {
    if (ws.readyState !== ws.OPEN) continue;
    if (wallId && !ws.wallIds?.has(wallId)) continue;
    ws.send(raw);
  }
}

// Atajo para eventos ligados a un post (usa post.wall como scope).
// `post` puede ser un doc o un lean object con solo { wall }.
function deliver(type, post, data) {
  const wallId = post?.wall ? post.wall.toString() : null;
  deliverEvent(wallId, { type, ...data });
}

export function broadcastNewPost(post) {
  // Post nuevo siempre parte con contadores en cero; se incluyen para
  // que el payload tenga la misma forma que GET /posts.
  deliver('post:new', post, {
    post: { ...post.toJSON(), reactions: {}, commentsCount: 0 },
  });
}

export function broadcastPostUpdate(post) {
  deliver('post:updated', post, { post: post.toJSON() });
}

export function broadcastPostDelete(post) {
  deliver('post:deleted', post, { postId: post.id });
}

// --- Comentarios --------------------------------------------------------

export function broadcastNewComment(comment, post) {
  deliver('comment:new', post, {
    postId: comment.post.toString(),
    // reactions:{} → misma forma que en GET /posts/:postId/comments
    // (un comentario recién creado no tiene reacciones).
    comment: { ...comment.toJSON(), reactions: {} },
  });
}

export function broadcastCommentUpdate(comment, post) {
  deliver('comment:updated', post, {
    postId: comment.post.toString(),
    // El comentario editado no trae `reactions`: el frontend hace
    // merge y conserva los conteos que ya tenía.
    comment: comment.toJSON(),
  });
}

export function broadcastCommentDelete(comment, post) {
  deliver('comment:deleted', post, {
    postId: comment.post.toString(),
    commentId: comment.id,
  });
}

// --- Conteos de reacciones (agregados + debounce) -----------------------
// Emitir un evento POR reacción individual inundaría los sockets.
// En su lugar se emite el conteo agregado por tipo, y si llegan
// varias reacciones seguidas al mismo post/comentario se emite UNA
// sola vez con el conteo final (~300 ms tras la última).
const COUNT_DEBOUNCE_MS = 300;
const pendingCounts = new Map(); // key → timer

function schedule(key, work) {
  clearTimeout(pendingCounts.get(key));
  pendingCounts.set(
    key,
    setTimeout(async () => {
      pendingCounts.delete(key);
      try {
        await work();
      } catch (err) {
        console.error(`Error emitiendo conteo (${key}): ${err.message}`);
      }
    }, COUNT_DEBOUNCE_MS),
  );
}

// { tipo: total } agrupando los docs de `model` filtrados por `field`.
async function groupByType(model, field, id) {
  const rows = await model.aggregate([
    { $match: { [field]: new mongoose.Types.ObjectId(String(id)) } },
    { $group: { _id: '$type', total: { $sum: 1 } } },
  ]);
  const counts = {};
  for (const row of rows) counts[row._id] = row.total;
  return counts;
}

// Conteo de reacciones de un POST → evento "reaction:changed".
// Llamar tras crear o borrar una reacción del post.
export function schedulePostReactionCounts(postId, wall) {
  const id = String(postId);
  schedule(`post-reactions:${id}`, async () => {
    const counts = await groupByType(Reaction, 'post', id);
    deliverEvent(wall ? String(wall) : null, {
      type: 'reaction:changed',
      postId: id,
      counts,
    });
  });
}

// Conteo de reacciones de un COMENTARIO → "comment-reaction:changed".
// Llamar tras crear o borrar una reacción del comentario.
export function scheduleCommentReactionCounts(commentId, postId, wall) {
  const id = String(commentId);
  schedule(`comment-reactions:${id}`, async () => {
    const counts = await groupByType(CommentReaction, 'comment', id);
    deliverEvent(wall ? String(wall) : null, {
      type: 'comment-reaction:changed',
      commentId: id,
      postId: postId ? String(postId) : null,
      counts,
    });
  });
}

// Envía un evento a TODOS los sockets de UN usuario específico.
// A diferencia de deliverEvent (que filtra por muro), las
// notificaciones son personales: no dependen del scope del post.
export function sendToUser(userId, event) {
  const set = socketsByUser.get(String(userId));
  if (!set?.size) return;
  const raw = JSON.stringify(event);
  for (const ws of set) {
    if (ws.readyState === ws.OPEN) ws.send(raw);
  }
}

// Adjunta el servidor WS al servidor HTTP de Express.
export function initRealtime(server) {
  const wss = new WebSocketServer({ noServer: true });

  // El handshake WS llega como un "upgrade" del servidor HTTP.
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');

    // Solo nuestra ruta de stream usa upgrade; el resto se cierra.
    if (url.pathname !== `${config.apiPrefix}/stream`) {
      socket.destroy();
      return;
    }

    let payload;
    try {
      payload = jwt.verify(url.searchParams.get('token') ?? '', config.jwtSecret);
    } catch {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, payload.sub);
    });
  });

  wss.on('connection', async (ws, userId) => {
    ws.userId = String(userId);
    ws.isAlive = true;
    try {
      ws.wallIds = await loadWallIds(ws.userId);
    } catch {
      ws.wallIds = new Set(); // sin muros: solo recibirá posts públicos
    }
    track(ws.userId, ws);

    // Cualquier mensaje del cliente marca el socket como vivo;
    // el protocolo solo espera {"type":"pong"}.
    ws.on('message', () => {
      ws.isAlive = true;
    });

    ws.on('close', () => untrack(ws.userId, ws));
    ws.on('error', () => untrack(ws.userId, ws));

    ws.send(JSON.stringify({ type: 'welcome', userId: ws.userId }));
  });

  // Ping cada 30 s: si un socket no respondió desde el ping anterior
  // se considera muerto y se termina (libera memoria).
  const heartbeat = setInterval(() => {
    for (const ws of liveSockets) {
      if (!ws.isAlive) {
        untrack(ws.userId, ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.send(JSON.stringify({ type: 'ping' }));
    }
  }, HEARTBEAT_MS);

  wss.on('close', () => clearInterval(heartbeat));
}
