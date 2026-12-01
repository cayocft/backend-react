# Documentación de la API — Backend CFT

Esta es la guía para consumir el backend desde tu frontend.

> La documentación está separada por tema:
>
> - **Este documento:** autenticación, posts, reacciones, comentarios
>   y usuarios (la API base).
> - [documentacion-mi-mural.md](./documentacion-mi-mural.md): muros de
>   clase privados con código de invitación.
> - [documentacion-tiempo-real.md](./documentacion-tiempo-real.md):
>   canal WebSocket que avisa cambios en vivo.

## Índice

- [Información general](#información-general)
- [Cómo levantar el servidor](#cómo-levantar-el-servidor)
- [Resumen de endpoints](#resumen-de-endpoints)
- [Autenticación](#autenticación)
  - [POST `/auth/register`](#post-authregister)
  - [POST `/auth/login`](#post-authlogin)
  - [GET `/auth/me`](#get-authme)
- [Posts](#posts)
  - [GET `/posts`](#get-posts)
  - [GET `/posts/:id`](#get-postsid)
  - [GET `/posts/mine`](#get-postsmine)
  - [POST `/posts`](#post-posts)
  - [PUT `/posts/:id`](#put-postsid)
  - [DELETE `/posts/:id`](#delete-postsid)
- [Reacciones](#reacciones)
  - [GET `/posts/:postId/reactions`](#get-postspostidreactions)
  - [POST `/posts/:postId/reactions`](#post-postspostidreactions)
  - [DELETE `/reactions/:id`](#delete-reactionsid)
- [Comentarios](#comentarios)
  - [GET `/posts/:postId/comments`](#get-postspostidcomments)
  - [POST `/posts/:postId/comments`](#post-postspostidcomments)
  - [PUT `/comments/:id`](#put-commentsid)
  - [DELETE `/comments/:id`](#delete-commentsid)
- [Reacciones a comentarios](#reacciones-a-comentarios)
  - [GET `/comments/:commentId/reactions`](#get-commentscommentidreactions)
  - [POST `/comments/:commentId/reactions`](#post-commentscommentidreactions)
  - [DELETE `/comment-reactions/:id`](#delete-comment-reactionsid)
- [Usuarios](#usuarios)
  - [GET `/users`](#get-users)
  - [GET `/users/:id`](#get-usersid)
- [Tiempo real (WebSocket)](#tiempo-real-websocket)
- [Formato de errores](#formato-de-errores)
- [Ejemplos completos con `fetch`](#ejemplos-completos-con-fetch)

---

## Información general

| Dato | Valor |
| --- | --- |
| **URL base** | `https://backend-react-fcsl.onrender.com/api-backend` |
| **Formato** | JSON (`Content-Type: application/json`) |
| **Autenticación** | Token JWT en el header `Authorization: Bearer <token>` |

> Todas las rutas de esta documentación van **después** del prefijo
> `/api-backend`. Por ejemplo, el endpoint `/auth/login` se consume en
> `https://backend-react-fcsl.onrender.com/api-backend/auth/login`.

## Cómo levantar el servidor

```bash
npm install
npm run db:seed   # carga datos de ejemplo (opcional pero recomendado)
npm run dev
```

Cuando está listo verás en consola:

```
API lista en https://backend-react-fcsl.onrender.com/api-backend
```

### Usuarios de prueba

| Email | RUT | Password |
| --- | --- | --- |
| `docente@cft.cl` | `11.111.111-1` | `123456` |
| `estudiante@cft.cl` | `17.370.131-4` | `123456` |

> **Sobre los IDs:** el backend usa **MongoDB**, así que todos los `id`
> son **ObjectId**: strings de 24 caracteres hexadecimales como
> `"507f1f77bcf86cd799439011"`. No son números — guárdalos y envíalos
> como texto. Los ejemplos de esta guía muestran el formato real.

---

## Resumen de endpoints

| Método | Ruta | ¿Token? | Descripción |
| --- | --- | --- | --- |
| GET | `/health` | No | Verificar que el servidor responde |
| POST | `/auth/register` | No | Registrar un usuario nuevo |
| POST | `/auth/login` | No | Iniciar sesión y obtener token |
| GET | `/auth/me` | Sí | Datos del usuario autenticado |
| GET | `/posts` | No | Feed global: solo posts públicos (`wall: null`), paginados |
| GET | `/posts/:id` | No* | Post completo: autor, conteos, preview de comentarios y reacciones |
| GET | `/posts/mine` | Sí | Mis posts PÚBLICOS (`wall: null`) con comentarios y reacciones embebidos |
| POST | `/posts` | Sí | Crear un post (`wallId` opcional → publicar en un muro) |
| PUT | `/posts/:id` | Sí | Editar un post (solo el autor) |
| DELETE | `/posts/:id` | Sí | Eliminar un post (solo el autor, dentro de 5 min de creado) |
| GET | `/posts/:postId/reactions` | No* | Ver reacciones de un post |
| POST | `/posts/:postId/reactions` | Sí | Reaccionar a un post |
| DELETE | `/reactions/:id` | Sí | Quitar una reacción (solo el autor) |
| GET | `/posts/:postId/comments` | No* | Comentarios paginados (`limit`/`cursor` → `nextCursor`) |
| POST | `/posts/:postId/comments` | Sí | Comentar un post |
| PUT | `/comments/:id` | Sí | Editar un comentario (solo el autor) |
| DELETE | `/comments/:id` | Sí | Eliminar un comentario (solo el autor, dentro de 5 min de creado) |
| GET | `/comments/:commentId/reactions` | No* | Ver reacciones de un comentario |
| POST | `/comments/:commentId/reactions` | Sí | Reaccionar a un comentario |
| DELETE | `/comment-reactions/:id` | Sí | Quitar una reacción de un comentario (solo el autor) |
| GET | `/users` | No | Listar usuarios |
| GET | `/users/:id` | No | Usuario con sus posts |
| WS | `/stream` | Sí (en query) | Canal de tiempo real: avisa cambios de posts, comentarios y reacciones → [documentacion-tiempo-real.md](./documentacion-tiempo-real.md) |

> **Comentarios y reacciones ya NO son anónimos**: para crear, comentar
> o reaccionar hay que iniciar sesión — el autor se toma del token JWT,
> no del body. Los `DELETE` solo los puede hacer el dueño del recurso.
>
> \* **Posts de muro:** los endpoints marcados con `No*` son públicos
> para posts normales, pero si el post/comentario pertenece a un
> **muro de clase** exigen sesión + membresía (ver
> [documentacion-mi-mural.md](./documentacion-mi-mural.md)).

---

## Autenticación

El backend usa **JWT (JSON Web Token)**. El flujo es:

1. El cliente hace `POST /auth/login` (o `/auth/register`) con email y contraseña.
2. El servidor responde con un `token` y los datos del `user`.
3. El cliente **guarda el token** (por ejemplo en `localStorage`).
4. Para consumir endpoints protegidos, el cliente envía el token en el header:

```
Authorization: Bearer eyJhbGciOiJIUzI1NiIs...
```

### POST `/auth/register`

Crea un usuario nuevo y devuelve el token (queda logueado de inmediato).
**No requiere token.**

**Body:**

```json
{
  "name": "Ana",
  "lastName": "Pérez",
  "rut": "20.123.456-5",
  "email": "ana@correo.cl",
  "password": "mipassword123"
}
```

> El `rut` debe ir con puntos y guion: formato `12.345.678-9`.
> Solo se valida el formato, **no** el dígito verificador.

**Respuesta `201 Created`:**

```json
{
  "user": {
    "id": "674f2a9c1e5b8d0f3a4b5c6d",
    "name": "Ana",
    "lastName": "Pérez",
    "rut": "20.123.456-5",
    "email": "ana@correo.cl",
    "createdAt": "2026-10-28T03:30:00.000Z"
  },
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | Datos inválidos (ver [formato de errores](#formato-de-errores)) | `{"error": "campo: mensaje", "details": [...]}` |
| 409 | El email ya está registrado | `{"error": "El email ya está registrado"}` |
| 409 | El RUT ya está registrado | `{"error": "El RUT ya está registrado"}` |

### POST `/auth/login`

Inicia sesión y devuelve el token. **No requiere token.**

**Body:**

```json
{
  "email": "docente@cft.cl",
  "password": "123456"
}
```

**Respuesta `200 OK`:**

```json
{
  "user": {
    "id": "507f1f77bcf86cd799439011",
    "name": "Docente",
    "lastName": "Demo",
    "rut": "11.111.111-1",
    "email": "docente@cft.cl",
    "createdAt": "2026-10-28T03:15:59.615Z"
  },
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | Body inválido | `{"error": "campo: mensaje", "details": [...]}` |
| 401 | Email o contraseña incorrectos | `{"error": "Credenciales inválidas"}` |

### GET `/auth/me`

Devuelve los datos del usuario dueño del token. **Requiere token.**

**Headers:** `Authorization: Bearer <token>`

**Respuesta `200 OK`:**

```json
{
  "user": {
    "id": "507f1f77bcf86cd799439011",
    "name": "Docente",
    "lastName": "Demo",
    "rut": "11.111.111-1",
    "email": "docente@cft.cl",
    "createdAt": "2026-10-28T03:15:59.615Z"
  }
}
```

**Errores posibles:** 401 sin token o token expirado.

---

## Posts

### GET `/posts`

Lista posts con los datos públicos de su autor, **paginado estilo
infinite scroll** (más recientes primero). **No requiere token.**

> Este es el **feed global**: solo devuelve publicaciones públicas
> (`wall: null`). Los posts de muros de clase NO aparecen aquí —
> se consumen desde `/walls/feed` y `/walls/:id/posts`
> (ver [documentacion-mi-mural.md](./documentacion-mi-mural.md)).

**Query params (opcionales):**

| Param | Default | Máx | Descripción |
| --- | --- | --- | --- |
| `limit` | `10` | `50` | Cantidad de posts por página |
| `cursor` | — | — | `id` del último post de la página anterior |

**Ejemplos:**

```
GET /posts?limit=10            → primera página
GET /posts?limit=10&cursor=507f191e810c19729de860ea  → página siguiente
```

> **¿Qué es el `cursor`?** En vez de usar números de página (`?page=2`),
> la API usa el `id` del último elemento que ya recibiste. El servidor
> busca todo lo que es "más antiguo" que ese post y te devuelve la
> siguiente tanda. Así, si mientras navegas alguien publica un post nuevo,
> no se repiten ni se saltan elementos (con `?page=` sí podría pasar).
> Es el mismo sistema que usan redes sociales como Facebook o Instagram
> para el scroll infinito. El flujo es siempre el mismo:
> pedir → recibir `nextCursor` → volver a pedir con ese cursor →
> repetir hasta que `nextCursor` sea `null`.

**Respuesta `200 OK`:**

```json
{
  "posts": [
    {
      "id": "507f191e810c19729de860ea",
      "title": "Primer post de Docente",
      "content": "Este es un post de ejemplo creado por el seed.",
      "createdAt": "2026-10-28T03:15:59.622Z",
      "author": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
      "reactions": { "like": 2, "love": 1 },
      "commentsCount": 3
    }
  ],
  "nextCursor": "507f191e810c19729de860ea"
}
```

> `nextCursor` → `id` del último post de la página. Para cargar más,
> repite la petición con `?limit=10&cursor=<nextCursor>`. Cuando es `null`
> no hay más posts (ocultar el botón / dejar de hacer scroll-fetch).
>
> Cada post trae `reactions` (conteo por tipo), `commentsCount` (total de
> comentarios) y `nextCursor` a nivel raíz para la paginación.

**Errores posibles:** `400` si `cursor` no es un ObjectId válido,
`404` si el cursor no corresponde a un post existente.

### GET `/posts/:id`

Obtiene un post por su ID **con todo incluido**: autor, conteos, una
vista previa de comentarios y el detalle de reacciones. **No requiere
token**, salvo que el post pertenezca a un muro de clase: en ese caso
se exige sesión + membresía (`401` sin token, `403` sin ser miembro).

**Query params (opcionales):**

| Param | Default | Máx | Descripción |
| --- | --- | --- | --- |
| `commentsLimit` | `10` | `50` | Cuántos comentarios incluye la vista previa |

> Los comentarios embebidos son solo una **vista previa** (los más
> recientes). Para cargar más usa
> `GET /posts/:postId/comments?limit=5&cursor=<id del último comentario>`
> (ver [Comentarios](#comentarios)). El `id` del último elemento de
> `post.comments` sirve como `cursor` inicial.

Ejemplo: `GET https://backend-react-fcsl.onrender.com/api-backend/posts/507f191e810c19729de860ea`

**Respuesta `200 OK`:**

```json
{
  "post": {
    "id": "507f191e810c19729de860ea",
    "title": "Primer post de Docente",
    "content": "Este es un post de ejemplo creado por el seed.",
    "createdAt": "2026-10-28T03:15:59.622Z",
    "author": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
    "reactions": { "like": 1, "love": 1, "wow": 1 },
    "commentsCount": 2,
    "comments": [
      {
        "id": "507f191e810c19729de860ec",
        "post": "507f191e810c19729de860ea",
        "content": "¡Buen post!",
        "author": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
        "createdAt": "2026-11-07T01:03:42.361Z",
        "reactions": { "like": 1, "love": 1 }
      }
    ],
    "reactionsDetail": [
      {
        "id": "507f191e810c19729de860eb",
        "post": "507f191e810c19729de860ea",
        "type": "like",
        "user": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
        "createdAt": "2026-11-07T01:03:42.355Z"
      }
    ]
  }
}
```

> Ideal para la vista de "detalle de publicación": con **una sola petición**
> tienes el post, sus contadores, una vista previa de comentarios y todas
> las reacciones. Los endpoints `/posts/:postId/comments` y
> `/posts/:postId/reactions` siguen existiendo si solo necesitas una parte.

**Errores posibles:** 400 si el ID no es válido o `commentsLimit` es
inválido, 404 si no existe.

### GET `/posts/mine`

"Mis publicaciones": devuelve **los posts públicos que escribí** en el
muro global (`wall: null`), cada uno con sus **comentarios y
reacciones embebidos**. Pensado para la vista "Mi actividad" del
usuario (ej: un botón dentro de Mi Mural). **Requiere token** y misma
paginación cursor que `GET /posts` (`limit` default 10, máx 50;
`&cursor=<nextCursor>`).

> Los posts que publiqué **dentro de muros privados NO aparecen aquí**
> — solo se ven dentro de su muro (`GET /walls/:id/posts`).

**Respuesta `200 OK`:**

```json
{
  "posts": [
    {
      "id": "6b064ed36c78fed3e3683ddd",
      "title": "Mi post",
      "content": "...",
      "createdAt": "2026-11-25T02:58:27.245Z",
      "author": { "id": "...", "name": "Estudiante" },
      "wall": null,
      "reactions": { "like": 2 },
      "commentsCount": 1,
      "comments": [
        {
          "id": "...",
          "content": "Buen aporte",
          "createdAt": "...",
          "author": { "id": "...", "name": "Docente" },
          "reactions": { "love": 1 }
        }
      ],
      "reactionsDetail": [
        { "id": "...", "type": "like", "user": { "id": "...", "name": "Docente" }, "createdAt": "..." }
      ]
    }
  ],
  "nextCursor": "6b064ed36c78fed3e3683ddd"
}
```

> - `wall` siempre viene `null` aquí (solo posts públicos).
> - `comments` trae **todos** los comentarios del post (con su conteo
>   de reacciones), y `reactionsDetail` a cada reacción con quién la
>   hizo — no hay que pedir nada más por separado.
> - Igual que `GET /users/:id`: ambos devuelven solo posts públicos.
>   La diferencia es que `/posts/mine` trae los comentarios y
>   reacciones embebidos y va paginado para lazy load.

**Errores posibles:** 400 cursor inválido, 401 sin token,
404 cursor no corresponde a un post.

### POST `/posts`

Crea un post. El autor se toma del token (no se envía en el body).
**Requiere token.**

**Headers:** `Authorization: Bearer <token>`

**Body:**

```json
{
  "title": "Mi primer post",
  "content": "Contenido del post...",
  "wallId": "6b064e7f6c78fed3e3683ddc"
}
```

- `wallId` → **opcional**. Sin él el post es público (feed global).
  Con él se publica dentro del muro: solo miembros pueden hacerlo
  (`403` si no lo eres, `404` si el muro no existe, `403` si está oculto).

**Respuesta `201 Created`:**

```json
{
  "post": {
    "id": "674f2a9c1e5b8d0f3a4b5c6e",
    "title": "Mi primer post",
    "content": "Contenido del post...",
    "author": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
    "createdAt": "2026-10-28T03:40:00.000Z"
  }
}
```

**Errores posibles:** 400 por datos inválidos, 401 sin token.

### PUT `/posts/:id`

Edita un post existente. **Requiere token y solo el autor puede editarlo.**

Se pueden enviar uno o ambos campos (`title`, `content`).

**Body:**

```json
{
  "title": "Título actualizado"
}
```

**Respuesta `200 OK`:** `{ "post": {...} }` con el post actualizado.

**Errores posibles:**

| Código | Caso |
| --- | --- |
| 401 | Sin token |
| 403 | El post pertenece a otro usuario |
| 404 | El post no existe |

### DELETE `/posts/:id`

Elimina un post. **Requiere token y solo el autor puede eliminarlo.**

> **⏱️ Ventana de 5 minutos:** un post solo se puede eliminar dentro
> de los **5 minutos posteriores a su creación**. Pasado ese tiempo
> el DELETE responde `403`
> `{"error": "Ya pasó la ventana de 5 minutos para eliminar este post"}`.
> La misma regla aplica a `DELETE /comments/:id`.
> (Editar no tiene límite de tiempo — solo eliminar.)

**Respuesta:** `204 No Content` (sin body).

**Errores posibles:** 401, 403 (no eres el autor **o** pasó la ventana
de 5 min), 404 (igual que PUT).

---

## Reacciones

Los usuarios pueden reaccionar a cualquier post (incluidos los propios).
**Reaccionar requiere token**: el usuario se toma del JWT, ya no hay
reacciones anónimas nuevas. (Las reacciones antiguas con `user: null`
pueden seguir apareciendo en datos de ejemplo.)

### Tipos de reacción disponibles

| `type` | Significado | Emoji sugerido |
| --- | --- | --- |
| `like` | Me gusta | 👍 |
| `love` | Me encanta / me emociona | ❤️ |
| `haha` | Me divierte | 😂 |
| `wow` | Me sorprende | 😮 |
| `sad` | Me entristece | 😢 |
| `angry` | Me enoja | 😡 |

Cualquier otro valor es rechazado con un `400`.

### Reglas

- Un usuario **no puede repetir el mismo tipo** en el mismo post
  (el servidor responde `409`), pero sí puede usar tipos distintos
  (`like` + `sad`, por ejemplo).
- El autor de un post **sí puede** reaccionar a su propia publicación.
- En posts de muro de clase, solo los **miembros del muro** pueden
  reaccionar (`403` si no lo eres).
- Para "quitar" una reacción guarda el `id` que devuelve el POST y luego
  llama a `DELETE /reactions/:id`.

### GET `/posts/:postId/reactions`

Devuelve el conteo por tipo y el detalle de cada reacción. **No requiere token.**

**Respuesta `200 OK`:**

```json
{
  "counts": { "like": 2, "love": 1, "wow": 1 },
  "reactions": [
    {
      "id": "507f191e810c19729de860eb",
      "type": "like",
      "createdAt": "2026-11-07T01:03:42.355Z",
      "user": { "id": "507f1f77bcf86cd799439011", "name": "Docente" }
    },
    {
      "id": "507f191e810c19729de860ec",
      "type": "love",
      "createdAt": "2026-11-07T01:03:42.355Z",
      "user": null
    }
  ]
}
```

> `user: null` → reacción **anónima antigua** (datos de ejemplo). Las
> reacciones nuevas siempre traen `user`. En tu interfaz puedes mostrar
> "Anónimo" en ese caso.
>
> Para posts de muro este GET exige sesión + membresía.
>
> Para pintar solo los contadores usa `counts`. El detalle sirve si quieres
> mostrar quién reaccionó.

**Errores posibles:** 400 si el ID no es válido, 401/403 si el post es
de muro y no tienes acceso, 404 si el post no existe.

### POST `/posts/:postId/reactions`

Crea una reacción. **Requiere token.**

**Headers:** `Authorization: Bearer <token>`

**Body:**

```json
{
  "type": "like"
}
```

- `type` → obligatorio, uno de la tabla de arriba.
- El usuario que reacciona se toma del token (no se envía en el body).

**Respuesta `201 Created`:**

```json
{
  "reaction": {
    "id": "674f2a9c1e5b8d0f3a4b5c6f",
    "post": "507f191e810c19729de860ea",
    "type": "love",
    "user": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
    "createdAt": "2026-11-07T01:07:08.217Z"
  },
  "counts": { "like": 2, "love": 2, "wow": 1 }
}
```

> La respuesta incluye `counts` ya actualizado, para refrescar los
> contadores sin hacer otra petición. Guarda `reaction.id` por si luego
> quieres quitarla con `DELETE`.

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | `type` inválido | `{"error": "type: El tipo debe ser uno de: like, love, haha, wow, sad, angry", "details": [...]}` |
| 401 | Sin token | `{"error": "Token no proporcionado"}` |
| 403 | Post de muro y no eres miembro | `{"error": "No eres miembro del muro de este post"}` |
| 404 | El post no existe | `{"error": "Post no encontrado"}` |
| 409 | Mismo usuario + mismo tipo | `{"error": "Ya reaccionaste a este post con este tipo"}` |

### DELETE `/reactions/:id`

Quita una reacción por su `id`. **Requiere token y solo el autor
puede eliminarla** (`403` si es de otro usuario o es una reacción
anónima antigua).

**Respuesta:** `204 No Content` (sin body).

**Errores posibles:** 400 si el ID no es válido, 401 sin token,
403 si no eres el autor, 404 si no existe.

---

## Comentarios

Respuestas de texto a un post. **Comentar requiere token**: el autor se
toma del JWT, ya no hay comentarios anónimos nuevos. (Los comentarios
antiguos con `author: null` pueden seguir apareciendo en datos de ejemplo.)

### GET `/posts/:postId/comments`

Lista los comentarios del post, **paginado estilo "cargar más"**
(más recientes primero). **No requiere token** para posts públicos;
para posts de muro exige sesión + membresía.

**Query params (opcionales):**

| Param | Default | Máx | Descripción |
| --- | --- | --- | --- |
| `limit` | `5` | `50` | Cantidad de comentarios por página |
| `cursor` | — | — | `id` del último comentario de la página anterior |

**Ejemplos:**

```
GET /posts/:postId/comments?limit=5            → primera página
GET /posts/:postId/comments?limit=5&cursor=507f191e810c19729de860ec  → siguientes
```

**Respuesta `200 OK`:**

```json
{
  "comments": [
    {
      "id": "507f191e810c19729de860ec",
      "post": "507f191e810c19729de860ea",
      "content": "¡Buen post!",
      "createdAt": "2026-11-07T01:03:42.361Z",
      "author": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
      "reactions": { "like": 1, "love": 1 }
    },
    {
      "id": "507f191e810c19729de860ed",
      "post": "507f191e810c19729de860ea",
      "content": "Comentario dejado por alguien anónimo.",
      "createdAt": "2026-11-07T01:03:42.361Z",
      "author": null,
      "reactions": {}
    }
  ],
  "nextCursor": "507f191e810c19729de860ed"
}
```

> `nextCursor` → `id` del último comentario. Para cargar más repite con
> `?limit=5&cursor=<nextCursor>`. Es `null` cuando no hay más — ahí se
> oculta el botón "Cargar más". También puedes comparar contra
> `commentsCount` del post para saber el total.
>
> `author: null` → comentario **anónimo antiguo** (datos de ejemplo).
> Los comentarios nuevos siempre traen `author`. Muestra "Anónimo"
> solo por compatibilidad.
>
> Cada comentario trae `reactions` con el **conteo por tipo** de las
> reacciones que ha recibido (ver [Reacciones a comentarios](#reacciones-a-comentarios)).

**Errores posibles:** 400 si el ID o `cursor` no son válidos,
401/403 si el post es de muro y no tienes acceso,
404 si el post no existe o el cursor no corresponde a un comentario.

### POST `/posts/:postId/comments`

Crea un comentario. **Requiere token.**

**Headers:** `Authorization: Bearer <token>`

**Body:**

```json
{
  "content": "Mi comentario"
}
```

- `content` → obligatorio, entre 1 y 500 caracteres.
- El autor se toma del token (no se envía `userId` en el body).

**Respuesta `201 Created`:**

```json
{
  "comment": {
    "id": "674f2a9c1e5b8d0f3a4b5c70",
    "post": "507f191e810c19729de860ea",
    "content": "Mi comentario",
    "createdAt": "2026-11-07T01:09:59.773Z",
    "author": { "id": "507f1f77bcf86cd799439011", "name": "Docente" }
  }
}
```

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | `content` vacío o muy largo | `{"error": "content: ...", "details": [...]}` |
| 401 | Sin token | `{"error": "Token no proporcionado"}` |
| 403 | Post de muro y no eres miembro | `{"error": "No eres miembro del muro de este post"}` |
| 404 | El post no existe | `{"error": "Post no encontrado"}` |

### PUT `/comments/:id`

Edita el contenido de un comentario. **Requiere token y solo el autor
puede editarlo** (`403` si es de otro usuario). Sin límite de tiempo.

**Body:**

```json
{ "content": "Comentario corregido" }
```

**Respuesta `200 OK`:** `{ "comment": {...} }` con el contenido nuevo.

**Errores posibles:** 400 si el ID no es válido o `content` queda
vacío, 401 sin token, 403 si no eres el autor, 404 si no existe.

### DELETE `/comments/:id`

Elimina un comentario por su `id`. **Requiere token y solo el autor
puede eliminarlo** (`403` si es de otro usuario o es un comentario
anónimo antiguo).

> **⏱️ Ventana de 5 minutos:** igual que los posts, un comentario solo
> se puede eliminar dentro de los **5 minutos posteriores a su
> creación** → `403`
> `{"error": "Ya pasó la ventana de 5 minutos para eliminar este comentario"}`.

**Respuesta:** `204 No Content` (sin body).

**Errores posibles:** 400 si el ID no es válido, 401 sin token,
403 si no eres el autor **o pasó la ventana de 5 min**, 404 si no existe.

> Al borrar un comentario también se eliminan **sus reacciones**.

---

## Reacciones a comentarios

Los comentarios también aceptan reacciones, con **las mismas reglas** que
las reacciones a posts: los GET son públicos (salvo contenido de muro),
los POST requieren token (el usuario sale del JWT, sin anónimos), los
DELETE solo los hace el autor, aceptan los mismos
[tipos](#tipos-de-reacción-disponibles) y un usuario no puede repetir el
mismo tipo en el mismo comentario (`409`).

### GET `/comments/:commentId/reactions`

Devuelve el conteo por tipo y el detalle. **No requiere token.**

**Respuesta `200 OK`:** misma forma que las reacciones de post
(`{ "counts": {...}, "reactions": [...] }`), donde cada reacción trae
`comment` (id del comentario) en vez de `post`.

### POST `/comments/:commentId/reactions`

Crea una reacción a un comentario. **Requiere token.**

**Headers:** `Authorization: Bearer <token>`

**Body:**

```json
{
  "type": "like"
}
```

**Respuesta `201 Created`:**

```json
{
  "reaction": {
    "id": "674f2a9c1e5b8d0f3a4b5c71",
    "comment": "507f191e810c19729de860ec",
    "type": "like",
    "user": { "id": "507f1f77bcf86cd799439011", "name": "Docente" },
    "createdAt": "2026-11-07T04:20:00.000Z"
  },
  "counts": { "like": 1 }
}
```

**Errores posibles:**

| Código | Caso | Respuesta |
| --- | --- | --- |
| 400 | `type` inválido | `{"error": "type: ...", "details": [...]}` |
| 401 | Sin token | `{"error": "Token no proporcionado"}` |
| 403 | Comentario de post de muro y no eres miembro | `{"error": "No eres miembro del muro de este comentario"}` |
| 404 | El comentario no existe | `{"error": "Comentario no encontrado"}` |
| 409 | Mismo usuario + mismo tipo | `{"error": "Ya reaccionaste a este comentario con este tipo"}` |

### DELETE `/comment-reactions/:id`

Quita una reacción a comentario por su `id`. **Requiere token y solo
el autor puede eliminarla.**

**Respuesta:** `204 No Content` (sin body).

**Errores posibles:** 400 si el ID no es válido, 401 sin token,
403 si no eres el autor, 404 si no existe.

---

## Usuarios

### GET `/users`

Lista todos los usuarios. **No requiere token.**

**Respuesta `200 OK`:**

```json
{
  "users": [
    {
      "id": "507f1f77bcf86cd799439011",
      "name": "Docente",
      "lastName": "Demo",
      "rut": "11.111.111-1",
      "email": "docente@cft.cl",
      "createdAt": "2026-10-28T03:15:59.615Z"
    }
  ]
}
```

### GET `/users/:id`

Obtiene un usuario con sus posts. **No requiere token.**

**Respuesta `200 OK`:**

```json
{
  "user": {
    "id": "507f1f77bcf86cd799439011",
    "name": "Docente",
    "lastName": "Demo",
    "rut": "11.111.111-1",
    "email": "docente@cft.cl",
    "createdAt": "2026-10-28T03:15:59.615Z",
    "posts": [
      { "id": "507f191e810c19729de860ea", "title": "Primer post...", "content": "...", "createdAt": "..." }
    ]
  }
}
```

---

## Tiempo real (WebSocket)

El backend expone un canal WebSocket en
`wss://backend-react-fcsl.onrender.com/api-backend/stream?token=<JWT>`
que avisa **al momento** cuando se crean, editan o eliminan posts,
comentarios y reacciones — tanto en el feed público como en los muros
de clase.

La especificación completa (protocolo de mensajes, scoping por muro,
hook de React, reconexión y cómo probarlo) está en
**[documentacion-tiempo-real.md](./documentacion-tiempo-real.md)**.

Resumen mínimo:

1. Conecta con el JWT del login en el query param `token`.
2. Responde `{"type":"pong"}` a cada `{ "type": "ping" }`.
3. Filtra los eventos por `scope` (`'global'` = feed público,
   `'wall'` = muros del usuario) y por `type` (`post:new`,
   `reaction:changed`, etc.).
4. Si el socket se cae, reconecta cada ~5 s y refetchea la vista.

---


## Formato de errores

Todos los errores devuelven un JSON con la clave `error`:

```json
{ "error": "Credenciales inválidas" }
```

Cuando el body no pasa la validación, el `error` ya incluye el nombre del
campo y su mensaje, y `details` trae el desglose estructurado por campo:

```json
{
  "error": "email: Debe ser un email válido | password: La contraseña debe tener al menos 6 caracteres",
  "details": [
    { "field": "email", "message": "Debe ser un email válido" },
    { "field": "password", "message": "La contraseña debe tener al menos 6 caracteres" }
  ]
}
```

- `error` → úsalo para `console.log`, alerts o mensajes al usuario.
- `details` → úsalo para marcar inputs específicos en un formulario
  (`details.find(d => d.field === 'email')`).

### Códigos de estado usados por la API

| Código | Significado |
| --- | --- |
| 200 | Todo bien (GET, PUT) |
| 201 | Recurso creado (POST) |
| 204 | Eliminado correctamente, sin contenido (DELETE) |
| 400 | Datos inválidos en la petición |
| 401 | Falta el token, o está vencido/alterado |
| 403 | Tienes token, pero no eres dueño del recurso |
| 404 | La ruta o el recurso no existe |
| 409 | Conflicto: email/RUT ya registrado, o reacción repetida |
| 500 | Error interno del servidor |

---

## Ejemplos completos con `fetch`

### Flujo completo: login → guardar token → crear post

```js
const API = 'https://backend-react-fcsl.onrender.com/api-backend';

// 1. Login
const loginRes = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'docente@cft.cl', password: '123456' }),
});
const { token } = await loginRes.json();
localStorage.setItem('token', token);

// 2. Crear un post (endpoint protegido)
const postRes = await fetch(`${API}/posts`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('token')}`,
  },
  body: JSON.stringify({ title: 'Hola', content: 'Mi primer post' }),
});
const { post } = await postRes.json();
```

### Listar posts con paginación (endpoint público)

```js
// Primera página
let cursor = null;
let hayMas = true;

while (hayMas) {
  const url = `${API}/posts?limit=10${cursor ? `&cursor=${cursor}` : ''}`;
  const res = await fetch(url);
  const { posts, nextCursor } = await res.json();

  // muestra o acumula `posts` en tu estado...
  cursor = nextCursor;
  hayMas = cursor !== null; // null = no quedan más posts
}
```

### Reaccionar a un post (requiere sesión)

```js
// El token basta: el backend toma el usuario del JWT.
const res = await fetch(`${API}/posts/507f191e810c19729de860ea/reactions`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('token')}`,
  },
  body: JSON.stringify({ type: 'like' }),
});
const { reaction, counts } = await res.json();

// Para quitar la reacción más tarde (solo el autor puede):
await fetch(`${API}/reactions/${reaction.id}`, {
  method: 'DELETE',
  headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
});
```

### Comentar un post (requiere sesión)

```js
const res = await fetch(`${API}/posts/507f191e810c19729de860ea/comments`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('token')}`,
  },
  body: JSON.stringify({ content: 'Mi comentario' }),
});
const { comment } = await res.json();

// El autor siempre viene en la respuesta:
console.log(comment.author?.name); // "Docente", "Estudiante", etc.
```

### Ejemplo con `curl`

```bash
# Login
curl -X POST https://backend-react-fcsl.onrender.com/api-backend/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"docente@cft.cl","password":"123456"}'

# Crear post con token
curl -X POST https://backend-react-fcsl.onrender.com/api-backend/posts \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer TU_TOKEN_AQUI" \
  -d '{"title":"Hola","content":"Mi primer post"}'
```

> En PowerShell usa comillas simples por fuera y escapa las comillas dobles
> internas con `\`, o guarda el JSON en un archivo y usa `-d '@body.json'`.
