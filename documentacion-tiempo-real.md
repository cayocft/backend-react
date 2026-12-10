# Documentación — Tiempo Real (WebSocket)

Esta guía explica cómo conectarte al canal WebSocket del backend para
que tu frontend se entere **al momento** cuando cambian posts,
comentarios y reacciones — sin hacer polling ni refrescar.

> Para los endpoints REST (login, posts, reacciones) revisa
> [documentacion.md](./documentacion.md). Para la lógica de muros de
> clase revisa [documentacion-mi-mural.md](./documentacion-mi-mural.md).
> Este documento solo cubre el canal de tiempo real.

## Índice

- [¿Qué es y para qué sirve?](#qué-es-y-para-qué-sirve)
- [Flujo básico](#flujo-básico)
- [Conexión](#conexión)
- [Mensajes que envía el servidor](#mensajes-que-envía-el-servidor)
- [Reglas de visibilidad (`scope`)](#reglas-de-visibilidad-scope)
- [Eventos y muros de clase](#eventos-y-muros-de-clase)
- [Forma del `post` en los eventos](#forma-del-post-en-los-eventos)
- [Ejemplo: hook de React](#ejemplo-hook-de-react)
- [Errores y reconexión](#errores-y-reconexión)
- [Probarlo sin frontend](#probarlo-sin-frontend)
- [Cosas que debes saber](#cosas-que-debes-saber)

---

## ¿Qué es y para qué sirve?

El backend expone **una sola conexión WebSocket** por pestaña. Por ella
el servidor te empuja avisos cuando:

- alguien crea, edita o elimina una publicación,
- alguien comenta o elimina un comentario,
- cambian las reacciones de un post o de un comentario.

Tú solo escuchas y actualizas tu estado de React. **Las acciones siguen
yendo por REST** (crear un post, comentar, reaccionar): el WebSocket es
solo de avisos, no para enviar datos.

## Flujo básico

1. El usuario hace login (`POST /auth/login`) y guardas el `token`.
2. Abres el WebSocket con ese token → recibes `{ "type": "welcome" }`.
3. Cada ~30 s llega `{ "type": "ping" }` → respondes `{"type":"pong"}`.
4. Mientras tanto llegan eventos (`post:new`, `reaction:changed`, …)
   y actualizas tu estado.
5. Si el usuario cierra sesión → cierras el socket.

## Conexión

```
wss://backend-react-fcsl.onrender.com/api-backend/stream?token=<TU_JWT>
```

- **Requiere token**: el mismo JWT del login, enviado en el query param
  `token` (el navegador no permite mandar el header `Authorization` en
  el handshake WebSocket). Sin token o con token inválido el servidor
  rechaza la conexión (`401`).
- En producción usa **`wss://`** (con doble `s`); en local
  `ws://localhost:3000/api-backend/stream?token=...`.
- Ojo: el token viaja en la URL del socket. Es la forma estándar para
  este proyecto, pero queda registrado en logs intermedios.
- Un mismo usuario puede tener varias pestañas/dispositivos conectados:
  cada conexión recibe los eventos por separado (es normal, no un bug).

## Mensajes que envía el servidor

Todos son JSON con una clave `type`:

| `type` | Cuándo | Payload |
| --- | --- | --- |
| `welcome` | Al conectar | `{ type, userId }` |
| `ping` | Cada ~30 s (keepalive) | `{ type: 'ping' }` |
| `post:new` | Alguien crea un post | `{ type, scope, wallId, post }` |
| `post:updated` | Alguien edita un post | `{ type, scope, wallId, post }` |
| `post:deleted` | Alguien elimina un post | `{ type, scope, wallId, postId }` |
| `comment:new` | Alguien comenta un post | `{ type, scope, wallId, postId, comment }` |
| `comment:updated` | Alguien edita un comentario | `{ type, scope, wallId, postId, comment }` |
| `comment:deleted` | Alguien elimina un comentario | `{ type, scope, wallId, postId, commentId }` |
| `reaction:changed` | Cambian las reacciones de un post | `{ type, scope, wallId, postId, counts }` |
| `comment-reaction:changed` | Cambian las reacciones de un comentario | `{ type, scope, wallId, postId, commentId, counts }` |
| `notification:new` | Nueva notificación personal (solo al destinatario) | `{ type, notification }` |

> **`counts`** es el conteo agregado por tipo: `{ like: 3, sad: 1 }`.
> El backend NO envía un evento por cada reacción: si llegan varias
> seguidas al mismo post/comentario, emite una sola actualización con
> el conteo final (~300 ms después de la última). Tu frontend solo
> debe reemplazar los números por los de `counts`.
>
> `comment` viene con la misma forma que en `GET /posts/:postId/comments`
> (`id`, `content`, `createdAt`, `author`, `reactions: {}`).

**IMPORTANTE:** cuando recibas `{ "type": "ping" }` debes responder
enviando `{"type":"pong"}`. Si no respondes, el servidor corta la
conexión. Además, ese intercambio mantiene despierta la instancia
gratuita de Render.

## Reglas de visibilidad (`scope`)

El servidor aplica la **misma lógica de acceso que los endpoints REST**
y filtra por ti — nunca recibirás eventos de un muro al que no perteneces:

- `scope: 'global'` → post público (`wallId: null`): lo reciben **todos
  los usuarios conectados**. Corresponde al feed de `GET /posts`.
- `scope: 'wall'` → post de un muro de clase: solo lo reciben los
  **miembros del muro** que estén conectados. El evento incluye `wallId`.
- `notification:new` → **no lleva scope**: es personal y va solo a los
  sockets del usuario destinatario. Ver la sección "Notificaciones"
  de `Red social comunidad completa.md` para su payload completo.

## Eventos y muros de clase

Los mismos eventos llegan con `scope: 'wall'` y `wallId` cuando el post
pertenece a un muro. Cómo filtrarlos según la vista:

| Vista de tu app | Filtra los eventos por |
| --- | --- |
| Feed global (`GET /posts`) | `msg.scope === 'global'` |
| Detalle de un muro (`GET /walls/:id/posts`) | `msg.scope === 'wall' && msg.wallId === <id del muro>` |
| "Mi mural" agregado (`GET /walls/feed`) | `msg.scope === 'wall'` (cualquiera de mis muros) |

**La membresía se aplica en vivo, sin reconectar.** Tu conexión se
entera al momento cuando cambian tus muros:

| Acción (vía REST) | Efecto en tu socket abierto |
| --- | --- |
| `POST /walls/join` (te unes) | Empiezas a recibir eventos de ese muro al instante |
| `POST /walls/:id/leave` (sales) | Dejas de recibirlos al instante |
| `DELETE /walls/:id/members/:userId` (te expulsan) | Dejas de recibirlos al instante |
| `POST /walls/:id/hide` (owner lo oculta) | Todos dejan de recibir eventos de ese muro |
| `POST /walls/:id/unhide` (owner lo muestra) | Los miembros vuelven a recibirlos |

> **Ojo con los muros ocultos:** mientras un muro está oculto **nadie**
> recibe sus eventos en vivo (ni el dueño), aunque REST permita seguir
> comentando o reaccionando en sus posts viejos. Piensa en un muro
> oculto como "archivado": existe, pero está en pausa.

## Forma del `post` en los eventos

`post:new` trae el post serializado igual que en `GET /posts`, con
`reactions: {}` y `commentsCount: 0` (recién creado):

```json
{
  "type": "post:new",
  "scope": "global",
  "wallId": null,
  "post": {
    "id": "665a1f2e...",
    "title": "Hola desde WS",
    "content": "...",
    "author": { "id": "664f...", "name": "Docente" },
    "wall": null,
    "createdAt": "2026-11-27T23:00:00.000Z",
    "reactions": {},
    "commentsCount": 0
  }
}
```

En posts de muro el `post.wall` trae el `id` del muro (igual que en
REST) y el evento además repite `wallId` en la raíz para filtrar fácil.

## Ejemplo: hook de React

```js
import { useEffect } from 'react';

const WS_URL = 'wss://backend-react-fcsl.onrender.com/api-backend/stream';

export function usePostStream(onEvent) {
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;

    let ws;
    let reconnectTimer;
    let closedByUs = false; // evita reconectar tras el unmount

    const connect = () => {
      ws = new WebSocket(`${WS_URL}?token=${token}`);

      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' })); // ¡obligatorio!
          return;
        }
        onEvent(msg);
      };

      // Si se cae (Render dormido, red, etc.) reintenta en 5 s.
      // Al reconectar conviene refetchear la vista para no perder
      // eventos ocurridos durante la caída.
      ws.onclose = () => {
        if (!closedByUs) reconnectTimer = setTimeout(connect, 5000);
      };
    };

    connect();

    // IMPORTANTE el cleanup: cancela la reconexión pendiente y
    // cierra el socket. Sin esto quedan conexiones "fantasma".
    return () => {
      closedByUs = true;
      clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);
}
```

> **React StrictMode:** en desarrollo (`npm run dev`) React monta los
> efectos **dos veces** → verás la conexión abrir y cerrar una vez al
> cargar. Es normal; con el cleanup de arriba queda una sola conexión
> activa. En producción (`build`) no ocurre.

Uso en el feed global:

```js
usePostStream((msg) => {
  if (msg.scope !== 'global') return;          // este feed solo muestra públicos
  if (msg.type === 'post:new') setPosts((p) => [msg.post, ...p]);
  if (msg.type === 'post:updated')
    setPosts((p) => p.map((x) => (x.id === msg.post.id ? { ...x, ...msg.post } : x)));
  if (msg.type === 'post:deleted')
    setPosts((p) => p.filter((x) => x.id !== msg.postId));
  if (msg.type === 'reaction:changed')
    setPosts((p) => p.map((x) => (x.id === msg.postId ? { ...x, reactions: msg.counts } : x)));
  // comentarios: sube/baja el contador del post afectado
  if (msg.type === 'comment:new')
    setPosts((p) => p.map((x) => (x.id === msg.postId ? { ...x, commentsCount: x.commentsCount + 1 } : x)));
  if (msg.type === 'comment:deleted')
    setPosts((p) => p.map((x) => (x.id === msg.postId ? { ...x, commentsCount: x.commentsCount - 1 } : x)));
});
```

Uso en el detalle de un post (comentarios cargados con
`GET /posts/:postId/comments`):

```js
usePostStream((msg) => {
  if (msg.postId !== postActual.id) return;    // solo el post en pantalla
  if (msg.type === 'comment:new')
    setComments((c) => [msg.comment, ...c]);
  if (msg.type === 'comment:updated')
    setComments((c) =>
      c.map((x) => (x.id === msg.comment.id ? { ...x, ...msg.comment } : x)),
    );
  if (msg.type === 'comment:deleted')
    setComments((c) => c.filter((x) => x.id !== msg.commentId));
  if (msg.type === 'comment-reaction:changed')
    setComments((c) =>
      c.map((x) => (x.id === msg.commentId ? { ...x, reactions: msg.counts } : x)),
    );
});
```

## Errores y reconexión

- El navegador **no te dice el motivo** de un cierre: si el token está
  vencido, el `onclose`/`onerror` se ve igual que una caída de red.
  Si el socket no conecta nunca, verifica el token con REST:

```js
const me = await fetch(`${API}/auth/me`, {
  headers: { Authorization: `Bearer ${token}` },
});
if (me.status === 401) {
  // Token vencido → pide login de nuevo, no sigas reintentando el WS
}
```

- Tras reconectar conviene **refetchear** la vista activa: los eventos
  emitidos mientras estabas desconectado no se reenvían.
- Si la pestaña queda mucho tiempo en segundo plano, el navegador puede
  pausar timers y el servidor corta por falta de `pong`. La reconexión
  lo cubre.

## Probarlo sin frontend

Desde la consola del navegador (con un token válido):

```js
const ws = new WebSocket('wss://backend-react-fcsl.onrender.com/api-backend/stream?token=PEGA_TU_TOKEN');
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  console.log(m);
  if (m.type === 'ping') ws.send('{"type":"pong"}');
};
// Ahora crea un post/comenta/reacciona desde Postman y mira la consola.
```

O con `wscat` en la terminal: `npx wscat -c "wss://.../stream?token=..."`.

## Cosas que debes saber

- **Tú también recibes tus propios eventos**: si creas un post, llega
  `post:new` además de la respuesta `201` del POST. **Deduplica por
  `post.id`** o no lo agregues desde el response REST y deja que el WS
  lo inserte — elige UNA de las dos estrategias.
- **Prepend y paginación conviven**: insertar posts nuevos arriba de la
  lista NO rompe `nextCursor`, porque el cursor apunta al post más
  antiguo que cargaste.
- **Eventos que NO existen** (no los busques): no hay eventos al
  unirse/ocultar muros ni al salir de ellos (el efecto es que cambian
  los eventos que recibes, ver
  [Eventos y muros de clase](#eventos-y-muros-de-clase)), ni cambios de
  perfil de usuario, ni reacciones individuales (solo `counts`
  agregados).
- **`comment:updated`**: el `comment` del payload NO trae `reactions` —
  haz merge sobre el comentario existente y conserva sus conteos.
- **CORS no aplica** al WebSocket: el token en la URL es suficiente,
  no hay que configurar nada extra.
- Si el usuario hace login nuevo (token distinto), cierra y reconecta
  el socket con el token nuevo.
- El canal es **solo de avisos**: las acciones (crear, comentar,
  reaccionar, unirse a muros) siguen yendo por los endpoints REST con
  `Authorization: Bearer`.
