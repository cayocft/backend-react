# Documentación — Muros de Clase (Mi Mural)

Esta guía explica cómo consumir los **muros de clase**: espacios privados
de publicación donde un docente (o cualquier usuario) crea un mural con un
**código de invitación** y sus estudiantes se unen para publicar,
comentar y reaccionar sin que el resto del mundo lo vea.

> Para la API general (login, posts públicos, usuarios) revisa
> [documentacion.md](./documentacion.md), y para el canal de tiempo
> real (WebSocket) revisa
> [documentacion-tiempo-real.md](./documentacion-tiempo-real.md).
> Este documento solo cubre los muros y cómo se relacionan con los posts.

## Índice

- [Antes de empezar](#antes-de-empezar)
- [¿Qué es un muro de clase?](#qué-es-un-muro-de-clase)
- [Reglas importantes](#reglas-importantes)
- [Información general](#información-general)
- [Resumen de endpoints](#resumen-de-endpoints)
- [Qué endpoint alimenta cada vista](#qué-endpoint-alimenta-cada-vista)
- [Crear un muro — `POST /walls`](#crear-un-muro--post-walls)
- [Mis muros (lista) — `GET /walls/mine`](#mis-muros-lista--get-wallsmine)
- [Unirse a un muro — `POST /walls/join`](#unirse-a-un-muro--post-wallsjoin)
- [Abandonar un muro — `POST /walls/:id/leave`](#abandonar-un-muro--post-wallsidleave)
- [Quitar un miembro — `DELETE /walls/:id/members/:userId`](#quitar-un-miembro--delete-wallsidmembersuserid)
- [Detalle del muro — `GET /walls/:id`](#detalle-del-muro--get-wallsid)
- [Posts de un muro — `GET /walls/:id/posts`](#posts-de-un-muro--get-wallsidposts)
- [Feed agregado de mis muros — `GET /walls/feed`](#feed-agregado-de-mis-muros--get-wallsfeed)
- [Publicar dentro de un muro — `POST /posts` + `wallId`](#publicar-dentro-de-un-muro--post-posts--wallid)
- [Ocultar / mostrar un muro — `POST /walls/:id/hide` y `/unhide`](#ocultar--mostrar-un-muro--post-wallsidhide-y-unhide)
- [Tiempo real en los muros](#tiempo-real-en-los-muros)
- [Ejemplos con `fetch`](#ejemplos-con-fetch)
- [Diferencias rápidas: feed global vs muro](#diferencias-rápidas-feed-global-vs-muro)

---

## Antes de empezar

Esta guía asume que **ya tienes el login funcionando** (ver
[documentacion.md](./documentacion.md), sección Autenticación):

1. `POST /auth/login` → guarda el `token` que devuelve.
2. **Todas** las llamadas de muros llevan el header
   `Authorization: Bearer <token>` — sin excepción.
3. Los `id` son ObjectId de 24 caracteres hex — trátalos como texto.

---

## ¿Qué es un muro de clase?

Piensa en un muro como el muro físico de una sala de clases: solo las
personas que entran a la sala ven lo que se escribe ahí.

- Cualquier usuario puede **crear** un muro con un nombre
  (ej: "Taller de Bases de Datos — Sección 3").
- Al crearlo, el backend genera un **código de invitación** único de
  6 caracteres alfanuméricos (ej: `H64VZT`). El dueño lo comparte por
  fuera (WhatsApp, correo, pizarra...).
  > Ojo: el código **lo puede ver cualquier miembro** (viene en
  > `GET /walls/:id` y `/walls/mine`), igual que el código de clase de
  > Google Classroom — es una invitación, no una contraseña secreta.
  > Si se filtra, el dueño puede expulsar al intruso con
  > `DELETE /walls/:id/members/:userId`.
- Quien tenga el código puede **unirse** al muro.
- Dentro del muro los miembros pueden **crear publicaciones, comentar
  y reaccionar**, igual que en el feed público — con la misma
  paginación "cargar más".
- El dueño puede **ocultar** el muro: deja de aparecer en el "Mi mural"
  de los miembros y en el feed agregado, pero él sigue viéndolo.

## Reglas importantes

| Regla | Detalle |
| --- | --- |
| **Crear un muro** | Cualquier usuario logueado. El creador queda como `owner` y primer miembro. |
| **Unirse a un muro** | Con el `inviteCode`. El código no distingue mayúsculas/minúsculas. |
| **Abandonar un muro** | Cualquier miembro, menos el dueño (él usa `hide`). |
| **Quitar un miembro** | Solo el `owner`, para expulsar a alguien que no corresponde. |
| **Publicar en un muro** | Solo miembros (incluido el dueño). Se hace con `POST /posts` + `wallId`. |
| **Comentar/reaccionar en posts de muro** | Solo miembros. |
| **Ver posts de muro** | Solo miembros (todos los endpoints de lectura lo exigen). |
| **Ocultar un muro** | Solo el `owner`. Nadie más puede hacerlo. |
| **Feed global `/posts`** | **No** muestra posts de muros — solo publicaciones públicas. |
| **Comentarios/reacciones** | Ya no son anónimos: todo requiere token y el autor sale del JWT. |

## Información general

- **Base URL:** `https://backend-react-fcsl.onrender.com/api-backend`
- **Todos los endpoints de muros requieren token:**
  `Authorization: Bearer <token>`
- **Formato:** JSON (`Content-Type: application/json`)
- Los `id` son ObjectId de MongoDB (strings de 24 caracteres hex).
- Todo objeto `wall` incluye `postsCount`: el total de publicaciones
  hechas dentro de ese muro (para mostrar "12 publicaciones" en la
  card sin pedir los posts).

## Resumen de endpoints

| Método | Ruta | Descripción |
| --- | --- | --- |
| POST | `/walls` | Crear un muro (genera el código de invitación) |
| GET | `/walls/mine` | Mis muros en 3 grupos: activos que creé (`owned`), archivados (`archived`), unidos (`joined`) |
| POST | `/walls/join` | Unirse a un muro con su código |
| POST | `/walls/:id/leave` | Abandonar un muro (miembros, no el dueño) |
| DELETE | `/walls/:id/members/:userId` | Expulsar a un miembro (solo owner) |
| GET | `/walls/:id` | Detalle del muro con owner y miembros |
| GET | `/walls/:id/posts` | Posts de ese muro, paginados |
| GET | `/walls/feed` | Feed agregado: posts de TODOS mis muros, paginado |
| POST | `/walls/:id/hide` | Ocultar el muro (solo owner) |
| POST | `/walls/:id/unhide` | Volver a mostrar el muro (solo owner) |

> Los endpoints de comentarios y reacciones sobre posts de muro son los
> **mismos** de siempre (`/posts/:postId/comments`, `/reactions`, etc.)
> — funcionan igual, solo que ahora exigen membresía. Ver
> [documentacion.md](./documentacion.md).

## Qué endpoint alimenta cada vista

Mapa rápido para quien construye la pantalla:

| Pantalla de tu app | Endpoint(s) que la alimentan |
| --- | --- |
| Sección "Mis muros" | `GET /walls/mine` → `owned` (activos que creé) + `archived` (ocultos míos) + `joined` (los que me uní) |
| Crear muro (form) | `POST /walls` → muestra el `inviteCode` para copiar/compartir |
| Unirse con código (input) | `POST /walls/join` |
| Detalle de un muro | `GET /walls/:id` + `GET /walls/:id/posts` + composer con `POST /posts` + `wallId` |
| Feed agregado "Mi mural" | `GET /walls/feed` (posts de todos mis muros en una lista) |
| Panel del dueño | `GET /walls/:id` (miembros) + `DELETE /walls/:id/members/:userId` + `hide`/`unhide` |
| Botón "salir del muro" | `POST /walls/:id/leave` |
| Botón "Mi actividad" | `GET /posts/mine` (solo mis posts PÚBLICOS del muro global, con comentarios y reacciones embebidos; ver [documentacion.md](./documentacion.md)) |

> **No confundas**: `GET /walls/mine` devuelve la **lista de muros**
> (para la sección de navegación) y `GET /walls/feed` devuelve los
> **posts** de todos tus muros mezclados (para el feed). Son cosas
> distintas — la primera es "a qué muros pertenezco", la segunda es
> "qué se publicó en ellos".

---

## Crear un muro — `POST /walls`

Crea un muro de clase. El backend genera el código de invitación.
**Requiere token.**

**Body:**

```json
{
  "name": "Taller de Bases de Datos — Sección 3"
}
```

**Respuesta `201 Created`:**

```json
{
  "wall": {
    "id": "6b064e7f6c78fed3e3683ddc",
    "name": "Taller de Bases de Datos — Sección 3",
    "inviteCode": "H64VZT",
    "owner": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
    "members": [{ "id": "507f1f77bcf86cd799439011", "name": "Docente" }],
    "hidden": false,
    "postsCount": 0,
    "createdAt": "2026-11-25T02:57:03.276Z"
  }
}
```

> **Muestra el `inviteCode` al usuario**: es lo que compartirá con su
> clase. No se puede cambiar después (no hay endpoint para eso).

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | `name` inválido | `{"error": "name: ...", "details": [...]}` |
| 401 | Sin token | `{"error": "Token no proporcionado"}` |

---

## Mis muros (lista) — `GET /walls/mine`

Devuelve la **lista de muros** del usuario separada en tres grupos:
los activos que creó (`owned`), los que archivó (`archived`) y los
que se unió con código (`joined`). Es lo que alimenta la sección
"Mis muros" de tu app. **Requiere token.**

**Respuesta `200 OK`:**

```json
{
  "owned": [
    {
      "id": "6b064e7f6c78fed3e3683ddc",
      "name": "Taller de Bases de Datos — Sección 3",
      "inviteCode": "H64VZT",
      "owner": { "id": "...", "name": "Docente" },
      "members": [{ "id": "...", "name": "Docente" }, { "id": "...", "name": "Estudiante" }],
      "hidden": false,
      "postsCount": 12,
      "createdAt": "2026-11-25T02:57:03.276Z"
    }
  ],
  "archived": [
    {
      "id": "6b07bbbb6c78fed3e3683def",
      "name": "Curso del semestre pasado",
      "hidden": true,
      "postsCount": 34,
      ...
    }
  ],
  "joined": [
    {
      "id": "6b07aaaa6c78fed3e3683abc",
      "name": "Ayudantía de Matemáticas",
      "inviteCode": "K2M9PQ",
      ...
    }
  ]
}
```

> - `owned` → muros que **yo creé** y están **activos**
>   (`hidden: false`).
> - `archived` → muros que **yo creé** y **oculté** (`hidden: true`).
>   "Archivar" permite limpiar el mural sin perder nada: el muro
>   sigue existiendo con todo su contenido y se reactiva con
>   `POST /walls/:id/unhide`.
> - `joined` → muros a los que **me uní con código**. Los muros
>   ocultos **no aparecen** aquí: para los miembros "desaparecen" de
>   su lista (solo el owner los ve, en su `archived`).
> - Cada muro trae `members` con la lista de integrantes — útil para
>   mostrar "12 miembros" o la lista de quiénes están.

**Errores posibles:** 401 sin token.

---

## Unirse a un muro — `POST /walls/join`

Une al usuario logueado a un muro usando su código de invitación.
**Requiere token.**

**Body:**

```json
{ "code": "h64vzt" }
```

> El código **no distingue mayúsculas de minúsculas**: `h64vzt`,
> `H64VZT` y `H64vZt` son equivalentes.

**Respuesta `200 OK`:** `{ "wall": {...} }` — el muro completo con el
usuario ya agregado a `members`.

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | Falta `code` o es muy largo | `{"error": "code: ...", "details": [...]}` |
| 401 | Sin token | `{"error": "Token no proporcionado"}` |
| 404 | Código inexistente o muro oculto | `{"error": "Código inválido o muro no disponible"}` |
| 409 | Ya eres miembro | `{"error": "Ya eres miembro de este muro"}` |

> **Al unirte con el socket abierto** empiezas a recibir los eventos
> del muro al instante, sin reconectar (ver
> [Tiempo real en los muros](#tiempo-real-en-los-muros)).

---

## Abandonar un muro — `POST /walls/:id/leave`

El usuario logueado sale del muro. **Requiere token.** Sin body.

**Respuesta `200 OK`:** `{ "wall": {...} }` — el muro con el usuario ya
fuera de `members`.

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | El dueño intenta abandonar su propio muro | `{"error": "El dueño no puede abandonar su propio muro"}` |
| 400 | ID inválido | `{"error": "ID inválido"}` |
| 401 | Sin token | `{"error": "Token no proporcionado"}` |
| 404 | No eres miembro (o el muro no existe) | `{"error": "No eres miembro de este muro"}` |

> El dueño no puede "abandonar": el muro es suyo. Para cerrarlo usa
> `POST /walls/:id/hide`. Tras salir, el muro desaparece del `joined`
> de `/walls/mine`, sus posts salen de `/walls/feed` y el socket
> deja de recibir sus eventos en vivo.

---

## Quitar un miembro — `DELETE /walls/:id/members/:userId`

Expulsa a un miembro del muro. **Requiere token y ser el dueño.**

**Respuesta `200 OK`:** `{ "wall": {...} }` — el muro sin ese miembro.

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | El dueño intenta quitarse a sí mismo | `{"error": "El dueño no puede quitarse a sí mismo"}` |
| 400 | ID inválido (`id` o `userId`) | `{"error": "ID inválido"}` |
| 401 | Sin token | `{"error": "Token no proporcionado"}` |
| 403 | No eres el dueño | `{"error": "Solo el dueño puede quitar miembros"}` |
| 404 | Ese usuario no es miembro | `{"error": "Ese usuario no es miembro del muro"}` |

> Caso de uso típico: alguien se unió con un código que se filtró y no
> corresponde al curso. El expulsado deja de ver el muro (sale de su
> `joined` y de su `/walls/feed`) y deja de recibir sus eventos en vivo
> al instante.

---

## Detalle del muro — `GET /walls/:id`

Devuelve el muro con `owner` y `members` (nombre de cada usuario).
**Requiere token y ser miembro** (`403` si no lo eres).

**Respuesta `200 OK`:**

```json
{
  "wall": {
    "id": "6b064e7f6c78fed3e3683ddc",
    "name": "Taller de Bases de Datos — Sección 3",
    "inviteCode": "H64VZT",
    "owner": { "id": "...", "name": "Docente" },
    "members": [
      { "id": "...", "name": "Docente" },
      { "id": "...", "name": "Estudiante" }
    ],
    "hidden": false,
    "postsCount": 12,
    "createdAt": "2026-11-25T02:57:03.276Z"
  }
}
```

**Errores posibles:** 400 ID inválido, 401 sin token,
403 no eres miembro, 404 no existe.

---

## Posts de un muro — `GET /walls/:id/posts`

Lista las publicaciones de **ese muro específico**, con la misma
paginación cursor-based del feed global. **Requiere token + membresía.**

**Query params (opcionales):**

| Param | Default | Máx | Descripción |
| --- | --- | --- | --- |
| `limit` | `10` | `50` | Posts por página |
| `cursor` | — | — | `id` del último post de la página anterior |

**Ejemplos:**

```
GET /walls/6b064e7f6c78fed3e3683ddc/posts?limit=10
GET /walls/6b064e7f6c78fed3e3683ddc/posts?limit=10&cursor=<nextCursor>
```

**Respuesta `200 OK`:** igual que `GET /posts`:

```json
{
  "posts": [
    {
      "id": "6b064ed36c78fed3e3683ddd",
      "title": "Duda sobre JOIN",
      "content": "No entiendo la diferencia entre INNER y LEFT JOIN",
      "createdAt": "2026-11-25T02:58:27.245Z",
      "author": { "id": "...", "name": "Docente" },
      "wall": "6b064e7f6c78fed3e3683ddc",
      "reactions": { "like": 1 },
      "commentsCount": 1
    }
  ],
  "nextCursor": null
}
```

> Cada post trae `wall` (el id del muro) además de `reactions` y
> `commentsCount`. `nextCursor: null` = no hay más posts.

**Errores posibles:** 400 ID/cursor inválido, 401 sin token,
403 no eres miembro, 404 muro o cursor no existe.

---

## Feed agregado de mis muros — `GET /walls/feed`

Devuelve **todos los posts de todos los muros visibles para mí**
(los que creé + los que me uní, excluyendo los ocultos), mezclados
en un solo feed ordenado por fecha. Es lo que alimenta la vista
"Mi mural". **Requiere token.**

**Query params:** iguales que `/walls/:id/posts` (`limit`, `cursor`).

**Respuesta `200 OK`:**

```json
{
  "posts": [ { "id": "...", "title": "...", "wall": "...", "...": "..." } ],
  "nextCursor": "6b064ed36c78fed3e3683ddd"
}
```

> Si no tengo muros (o todos están ocultos), responde
> `{ "posts": [], "nextCursor": null }`.
>
> El cursor funciona igual que en el feed global: repite la petición
> con `&cursor=<nextCursor>` hasta que sea `null`.

**Errores posibles:** 400 cursor inválido, 401 sin token,
404 si el cursor no corresponde a un post.

---

## Publicar dentro de un muro — `POST /posts` + `wallId`

El endpoint de posts es el mismo de siempre, pero acepta un campo
opcional `wallId`:

```json
{
  "title": "Duda sobre JOIN",
  "content": "No entiendo la diferencia entre INNER y LEFT JOIN",
  "wallId": "6b064e7f6c78fed3e3683ddc"
}
```

- **Sin `wallId`** → post público (aparece en el feed global `/posts`).
- **Con `wallId`** → post del muro (solo lo ven los miembros).

**Requiere token** y, si hay `wallId`, ser miembro del muro.

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | `wallId` no es ObjectId válido | `{"error": "wallId: ...", "details": [...]}` |
| 403 | No eres miembro del muro | `{"error": "No eres miembro de este muro"}` |
| 403 | El muro está oculto | `{"error": "Este muro está oculto y no admite publicaciones"}` |
| 404 | El muro no existe | `{"error": "Muro no encontrado"}` |

> Para comentar y reaccionar dentro del muro se usan los **mismos
> endpoints** de siempre — el backend detecta que el post tiene muro
> y exige membresía automáticamente.

---

## Ocultar / mostrar un muro — `POST /walls/:id/hide` y `/unhide`

Solo el **dueño** puede ocultar o volver a mostrar su muro.

**Request:** sin body, solo el token en el header.

**Respuesta `200 OK`:** `{ "wall": {...} }` con `hidden` actualizado.

**Qué pasa al ocultar:**

- El muro **desaparece** del `joined` de `/walls/mine` de los miembros.
- Sus posts **desaparecen** de `/walls/feed` de los miembros.
- El dueño lo ve en el grupo **`archived`** de su `/walls/mine`
  (con `hidden: true`) — el muro "archivado" conserva todo su
  contenido y puede usar `/unhide` para reactivarlo.
- El código de invitación sigue existiendo, pero `/walls/join` responde
  `404` mientras esté oculto (no se puede entrar a un muro oculto).

**Errores posibles:** 400 ID inválido, 401 sin token,
403 si no eres el dueño ("Solo el dueño puede ocultar este muro"),
404 si el muro no existe.

> Al ocultar un muro **todos** dejan de recibir sus eventos en vivo
> (incluido el dueño); al mostrarlo con `/unhide` los miembros vuelven
> a recibirlos — sin reconectar el socket.

---

## Tiempo real en los muros

Los muros se actualizan en vivo por el mismo canal WebSocket de siempre
(`/stream?token=<JWT>`). Los eventos de posts, comentarios y reacciones
de un muro llegan con `scope: 'wall'` y el `wallId` del muro, y **solo
los reciben los miembros conectados** — el servidor filtra por ti.

Cómo usarlos según la vista:

| Vista | Filtra por |
| --- | --- |
| Detalle de un muro (`GET /walls/:id/posts`) | `msg.scope === 'wall' && msg.wallId === <id del muro>` |
| "Mi mural" agregado (`GET /walls/feed`) | `msg.scope === 'wall'` (cualquiera de mis muros) |

Y la membresía se aplica en vivo, sin reconectar: al hacer
`POST /walls/join` empiezas a recibir eventos del muro al instante;
al hacer `leave`, ser expulsado o quedar oculto, dejas de recibirlos.

La especificación completa del canal (mensajes, `counts`, hook de
React, reconexión) está en
**[documentacion-tiempo-real.md](./documentacion-tiempo-real.md)**.

---

## Ejemplos con `fetch`

### Flujo completo: crear muro → invitar → publicar → feed

```js
const API = 'https://backend-react-fcsl.onrender.com/api-backend';
const token = localStorage.getItem('token');
const headers = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${token}`,
};

// 1. El docente crea el muro y obtiene el código para compartir
const { wall } = await (
  await fetch(`${API}/walls`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'Taller de Bases de Datos' }),
  })
).json();
console.log('Comparte este código:', wall.inviteCode); // "H64VZT"

// 2. El estudiante se une con el código
await fetch(`${API}/walls/join`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ code: wall.inviteCode }),
});

// 3. Cualquiera de los miembros publica dentro del muro
await fetch(`${API}/posts`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    title: 'Duda sobre JOIN',
    content: 'No entiendo INNER vs LEFT JOIN',
    wallId: wall.id,
  }),
});

// 4. "Mi mural": feed agregado de todos mis muros (paginado)
let cursor = null;
let hayMas = true;
while (hayMas) {
  const res = await fetch(
    `${API}/walls/feed?limit=10${cursor ? `&cursor=${cursor}` : ''}`,
    { headers },
  );
  const { posts, nextCursor } = await res.json();
  // acumula `posts` en tu estado...
  cursor = nextCursor;
  hayMas = cursor !== null;
}
```

### Lista de muros: activos vs archivados vs unidos

```js
const res = await fetch(`${API}/walls/mine`, { headers });
const { owned, archived, joined } = await res.json();

// owned    → "Mis muros" activos (los que creé)
// archived → "Archivados" (los que creé y oculté — solo el owner los ve)
// joined   → "Muros a los que me uní"
```

### Publicar en el muro desde la vista de detalle

```js
// En la pantalla del muro, el composer envía wallId:
await fetch(`${API}/posts`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    title,
    content,
    wallId: muroActual.id, // ← clave: publica dentro del muro
  }),
});
// Sin wallId el post caería en el feed global público.
```

---

## Diferencias rápidas: feed global vs muro

| | Feed global `/posts` | Muro `/walls/*` |
| --- | --- | --- |
| ¿Quién ve los posts? | Todo el mundo (público) | Solo miembros del muro |
| ¿Cómo se entra? | No hace falta nada | Con el código de invitación |
| ¿Comentarios anónimos? | No — todo requiere sesión | No — todo requiere sesión + membresía |
| Feed agregado personal | — | `GET /walls/feed` |
| Paginación | `limit` + `cursor` | Igual (`limit` + `cursor`) |

> **Regla de oro para el frontend:** si el usuario está viendo
> "Mi mural" o el detalle de un muro, todas las llamadas de
> posts/comentarios/reacciones deben llevar el `Authorization` header.
> En el feed público las lecturas pueden ir sin token, pero comentar
> y reaccionar siempre lo necesitan.
