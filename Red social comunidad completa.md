# Red social — Comunidad completa

API de las funcionalidades de comunidad: perfil propio (ver y
editar), cambio de contraseña, búsqueda de usuarios y sistema de
seguir amigos.

- Base de rutas: `/api-backend`
- Todas estas rutas **requieren token JWT**:
  `Authorization: Bearer <token>` — salvo `GET /users` y
  `GET /users/:id` que son públicas de solo lectura.
- Los errores responden `{ "error": "mensaje" }` (y en validaciones
  también `details` con el campo que falló).

## Índice

- [Resumen de endpoints](#resumen-de-endpoints)
- [Ver mi perfil — `GET /auth/me`](#ver-mi-perfil--get-authme)
- [Editar mi perfil — `PUT /auth/me`](#editar-mi-perfil--put-authme)
- [Cambiar contraseña — `PUT /auth/me/password`](#cambiar-contraseña--put-authmepassword)
- [Buscar usuarios — `GET /users/search`](#buscar-usuarios--get-userssearchqtexto)
- [Seguir — `POST /users/:id/follow`](#seguir--post-usersidfollow)
- [Dejar de seguir — `DELETE /users/:id/follow`](#dejar-de-seguir--delete-usersidfollow)
- [Mis amigos — `GET /users/me/following`](#mis-amigos--get-usersmefollowing)
- [Mis seguidores — `GET /users/me/followers`](#mis-seguidores--get-usersmefollowers)
- [Notificaciones](#notificaciones)
- [Listar usuarios — `GET /users`](#listar-usuarios--get-users)
- [Perfil público — `GET /users/:id`](#perfil-público--get-usersid)

## Resumen de endpoints

| Método | Ruta | Descripción | Token |
| --- | --- | --- | --- |
| GET | `/auth/me` | Ver mi perfil completo (incluye mi email) | ✅ |
| PUT | `/auth/me` | Editar `name`, `lastName`, `rut` (email NO) | ✅ |
| PUT | `/auth/me/password` | Cambiar contraseña (exige la actual) | ✅ |
| GET | `/users/search?q=<texto>` | Buscar amigos sin exponer correos | ✅ |
| POST | `/users/:id/follow` | Seguir a un usuario | ✅ |
| DELETE | `/users/:id/follow` | Dejar de seguir | ✅ |
| GET | `/users/me/following` | Lista de usuarios que sigo | ✅ |
| GET | `/users/me/followers` | Lista de usuarios que me siguen | ✅ |
| GET | `/notifications` | Mis notificaciones (paginado + `unreadCount`) | ✅ |
| GET | `/notifications/unread-count` | Solo el conteo para el badge | ✅ |
| PUT | `/notifications/:id/read` | Marcar una como leída | ✅ |
| PUT | `/notifications/read-all` | Marcar todas como leídas | ✅ |
| GET | `/users` | Todos los usuarios (sin email/rut) | pública |
| GET | `/users/:id` | Perfil público + sus posts públicos | pública |

---

## Ver mi perfil — `GET /auth/me`

Devuelve **mi** usuario completo — es la única ruta que expone el
email (el propio, que es información válida para el dueño de la
sesión).

**Respuesta `200 OK`:**

```json
{
  "user": {
    "id": "6b19778a55eedcbb15a72177",
    "name": "Ana",
    "lastName": "Lopez",
    "rut": "21.113.698-7",
    "email": "ana@cft.cl",
    "following": ["..."],
    "followers": ["..."],
    "followersCount": 3,
    "followingCount": 12,
    "createdAt": "2026-12-09T15:45:14.231Z"
  }
}
```

> **`followersCount` / `followingCount`** vienen calculados —
> muéstralos estilo Facebook: "3 seguidores · 12 siguiendo" sin
> tener que contar los arrays.

**Errores:** `401` sin token o token inválido.

---

## Editar mi perfil — `PUT /auth/me`

Actualiza los datos propios. **El correo NO se puede cambiar** — es
el identificador de login.

**Body (JSON)** — todos opcionales, pero al menos uno:

```json
{ "name": "Ana María", "lastName": "Lopez Soto", "rut": "21.113.698-7" }
```

| Campo | Regla |
| --- | --- |
| `name` | mín. 2 caracteres |
| `lastName` | mín. 2 caracteres |
| `rut` | formato `12.345.678-9`; único → `409` si otro usuario lo tiene |
| `email` | **rechazado** → `400` (no editable) |

**Respuesta `200 OK`:** `{ "user": {...} }` con los datos ya
actualizados.

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | Envías `email`, body vacío, nombre corto o RUT mal formateado |
| 401 | Sin token |
| 404 | Usuario no encontrado |
| 409 | El RUT ya está registrado por otro usuario |

---

## Cambiar contraseña — `PUT /auth/me/password`

Exige la contraseña actual para confirmar identidad.

**Body (JSON):**

```json
{ "currentPassword": "123456", "newPassword": "nueva123" }
```

| Campo | Regla |
| --- | --- |
| `currentPassword` | obligatoria; si no coincide → `401` |
| `newPassword` | mín. 6 caracteres |

**Respuesta `200 OK`:**

```json
{ "message": "Contraseña actualizada correctamente" }
```

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | `newPassword` < 6 caracteres o falta `currentPassword` |
| 401 | Sin token, o `currentPassword` incorrecta |

> Tras el cambio, la contraseña vieja deja de funcionar
> inmediatamente en `/auth/login`. Los tokens JWT ya emitidos siguen
> válidos hasta su expiración (comportamiento normal de JWT).

---

## Buscar usuarios — `GET /users/search?q=<texto>`

Busca amigos por nombre, apellido, nombre + apellido combinado, o
correo. **La respuesta nunca incluye el correo.**

- Solo usuarios autenticados.
- `q` mínimo 2 caracteres → si no, `400`
  `{"error": "La búsqueda debe tener al menos 2 caracteres"}`.
- Case-insensitive, match parcial, máximo 20 resultados.
- El propio usuario no aparece en sus resultados.

**Respuesta `200 OK`:**

```json
{
  "users": [
    { "name": "manuel", "lastName": "sarapura", "id": "6af46eca704156f1f696f706" }
  ]
}
```

**Errores:** `400` q < 2 caracteres · `401` sin token.

---

## Seguir — `POST /users/:id/follow`

Sin body. Agrega `:id` a mi `following` y a mí en sus `followers`.

**Respuesta `200 OK`:**

```json
{ "following": true, "followersCount": 3 }
```

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | Seguirse a sí mismo |
| 400 | ID inválido |
| 401 | Sin token |
| 404 | Usuario no existe |
| 409 | Ya lo sigues |

---

## Dejar de seguir — `DELETE /users/:id/follow`

Sin body. Quita la relación en ambos documentos.

**Respuesta `200 OK`:**

```json
{ "following": false, "followersCount": 2 }
```

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | ID inválido |
| 401 | Sin token |
| 404 | Usuario no existe |
| 409 | No lo estabas siguiendo |

---

## Mis amigos — `GET /users/me/following`

Lista de usuarios que **yo** sigo. Solo el autenticado ve la suya.

**Respuesta `200 OK`:**

```json
{
  "following": [
    { "name": "Ana", "lastName": "Pérez", "id": "..." }
  ]
}
```

**Errores:** `401` sin token.

---

## Mis seguidores — `GET /users/me/followers`

Lista de usuarios que **me siguen a mí**. Solo el autenticado ve la
suya. Complemento de `/me/following`: entre las dos el frontend
puede pintar la sección estilo Facebook ("Seguidores" y
"Siguiendo" con sus listas).

**Respuesta `200 OK`:**

```json
{
  "followers": [
    { "name": "Usr", "lastName": "Bbb", "id": "..." }
  ]
}
```

**Errores:** `401` sin token.

---

## Notificaciones

Notificaciones personales en **tiempo real** (WebSocket) + historial
persistido para el panel 🔔 y el badge de no leídas.

**Cuándo se genera una:**

| `type` | Cuándo |
| --- | --- |
| `comment:on-post` | Alguien comentó mi publicación |
| `reaction:on-post` | Alguien reaccionó a mi publicación |
| `reaction:on-comment` | Alguien reaccionó a mi comentario |
| `follow` | Alguien me siguió |

Reglas: las acciones sobre contenido **propio no notifican**
(comentar tu propio post no te avisa) y no se duplican — si ya hay
una no leída idéntica (mismo actor + tipo + objetivo) no se crea
otra.

### En tiempo real — evento WebSocket `notification:new`

Con el socket conectado (`/stream?token=<jwt>`), al destinatario le
llega al instante — **solo a él**, no por muro:

```json
{
  "type": "notification:new",
  "notification": {
    "id": "...",
    "type": "reaction:on-post",
    "reaction": "like",
    "read": false,
    "createdAt": "...",
    "actor": { "id": "...", "name": "Noti", "lastName": "Bb" },
    "post": { "id": "...", "title": "Post noti", "wall": null },
    "comment": null
  }
}
```

`post` trae `title` y `wall` (sabrás si fue en muro privado:
`wall !== null`); `comment` trae `content` cuando aplica;
`reaction` trae el tipo (`like`, `love`...) solo en los
`reaction:*`. Con eso armas el texto sin otra petición:
"**Noti Bb** reaccionó 👍 a tu publicación **Post noti**".

### Historial — `GET /notifications`

`?limit` (default 20, máx 50) + `cursor` (`nextCursor` de la página
anterior). Responde:

```json
{
  "notifications": [ ...misma forma que el evento WS... ],
  "nextCursor": "...",
  "unreadCount": 4
}
```

`unreadCount` = total de no leídas — alimenta el badge de la
campana.

### Badge — `GET /notifications/unread-count`

Solo el número: `{ "unreadCount": 4 }`. Úsalo al cargar la app; en
vivo incréméntalo con cada `notification:new` del socket.

### Marcar leídas

- `PUT /notifications/:id/read` → `{ "notification": {...} }` con
  `read: true`. Solo el destinatario (`403` si es ajena).
- `PUT /notifications/read-all` → `{ "marked": 3 }` — todas de una.

**Errores:** `400` ID/cursor inválido · `401` sin token · `403`
notificación ajena · `404` no existe.

---

## Listar usuarios — `GET /users`

Todos los usuarios, más recientes primero. **Pública** — responde
solo `{ id, name, lastName, createdAt }` por usuario (sin email ni
RUT).

---

## Perfil público — `GET /users/:id`

Perfil de cualquier usuario + sus **posts públicos** (`wall: null`)
— los que escribió dentro de muros privados no se ven aquí.

**Respuesta `200 OK`:**

```json
{
  "user": {
    "id": "...",
    "name": "Docente",
    "lastName": "Prueba",
    "following": [],
    "followers": [],
    "followersCount": 5,
    "followingCount": 2,
    "createdAt": "...",
    "posts": [
      { "title": "...", "content": "...", "createdAt": "...", "id": "..." }
    ]
  }
}
```

Sin email ni RUT. `following`/`followers` son arrays de ids;
`followersCount`/`followingCount` vienen calculados para mostrar
"X seguidores · Y siguiendo" en cualquier perfil.

**Errores:** `400` ID inválido · `404` no existe.

---

## Pruebas rápidas

```bash
TOKEN=... # login

# mi perfil
curl http://localhost:3000/api-backend/auth/me \
  -H "Authorization: Bearer $TOKEN"

# editar datos
curl -X PUT http://localhost:3000/api-backend/auth/me \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Ana María","rut":"21.113.698-7"}'

# intentar cambiar el correo → 400
curl -X PUT http://localhost:3000/api-backend/auth/me \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"email":"otro@cft.cl"}'

# cambiar contraseña
curl -X PUT http://localhost:3000/api-backend/auth/me/password \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"currentPassword":"123456","newPassword":"nueva123"}'
```
