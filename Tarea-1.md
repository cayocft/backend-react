# Tarea 1 — Endpoints de administración de contenido

Implementa los **5 endpoints** descritos abajo. Cada uno tiene su
ruta, reglas de negocio, respuestas esperadas y errores — síguelos
exactamente para que tu API sea compatible con la del proyecto.

## Contexto

- Base de rutas: `/api-backend`
- Todos los endpoints **requieren token JWT**:
  `Authorization: Bearer <token>` (middleware `requireAuth`).
- El autor/dueño se toma **del token** (`req.user.sub`), nunca del body.
- Modelos involucrados: `Post`, `Comment`, `Wall` (campos clave:
  `author`, `createdAt`, `owner`, `members`, `hidden`, `inviteCode`).

## Resumen

| # | Método | Ruta | Regla principal |
| --- | --- | --- | --- |
| 1 | POST | `/walls/:id/hide` | Solo el dueño del muro |
| 2 | DELETE | `/posts/:id` | Solo el autor, dentro de 5 min de creado |
| 3 | DELETE | `/comments/:id` | Solo el autor, dentro de 5 min de creado |
| 4 | POST | `/walls/:id/leave` | Cualquier miembro menos el dueño |
| 5 | DELETE | `/walls/:id/members/:userId` | Solo el dueño del muro |

---

## 1. Ocultar un muro privado — `POST /walls/:id/hide`

El dueño "archiva" su muro: deja de ser visible para los miembros
pero no se borra nada.

**Reglas:**

- Solo el `owner` del muro puede ocultarlo.
- Marca `hidden: true` en el documento del muro (no se elimina nada).

**Request:** sin body.

**Respuesta `200 OK`:**

```json
{ "wall": { "id": "...", "name": "...", "hidden": true, "postsCount": 12, "...": "..." } }
```

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | ID inválido |
| 401 | Sin token |
| 403 | No eres el dueño → `{"error": "Solo el dueño puede ocultar este muro"}` |
| 404 | El muro no existe |

**Efectos que deben quedar funcionando al ocultar:**

- El muro desaparece del `joined` de `/walls/mine` de los miembros y
  de `/walls/feed` — el dueño lo sigue viendo en `owned` con
  `hidden: true`.
- `POST /walls/join` con su código responde `404` mientras esté oculto.
- No se puede publicar dentro (`POST /posts` + `wallId` → `403`).

---

## 2. Eliminar una publicación — `DELETE /posts/:id`

**Reglas:**

- Solo el **autor** del post puede eliminarlo.
- **Ventana de 5 minutos:** solo se puede eliminar dentro de los
  5 minutos posteriores a su `createdAt`. Comparación sugerida:
  `Date.now() - post.createdAt.getTime() > 5 * 60 * 1000` → rechazar.
- Al borrar el post, borra también **sus comentarios, las reacciones
  del post y las reacciones de esos comentarios** (MongoDB no tiene
  borrado en cascada automático).

**Request:** sin body.

**Respuesta:** `204 No Content` (sin body).

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | ID inválido |
| 401 | Sin token |
| 403 | No eres el autor → `{"error": "Solo el autor puede eliminar este post"}` |
| 403 | Pasó la ventana → `{"error": "Ya pasó la ventana de 5 minutos para eliminar este post"}` |
| 404 | El post no existe |

---

## 3. Eliminar un comentario — `DELETE /comments/:id`

**Reglas:**

- Solo el **autor** del comentario puede eliminarlo.
- **Misma ventana de 5 minutos** desde su `createdAt`.
- Al borrarlo, borra también **las reacciones de ese comentario**.

**Request:** sin body.

**Respuesta:** `204 No Content` (sin body).

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | ID inválido |
| 401 | Sin token |
| 403 | No eres el autor → `{"error": "Solo el autor puede eliminar este comentario"}` |
| 403 | Pasó la ventana → `{"error": "Ya pasó la ventana de 5 minutos para eliminar este comentario"}` |
| 404 | El comentario no existe |

---

## 4. Salir de un muro — `POST /walls/:id/leave`

El usuario logueado abandona un muro al que se había unido.
**No se pierde nada**: sus publicaciones y comentarios dentro del
muro quedan intactos — solo sale de `members`.

**Reglas:**

- Quita al usuario del array `members` del muro.
- **El dueño NO puede salir de su propio muro** → `400`
  `{"error": "El dueño no puede abandonar su propio muro"}`
  (el muro es suyo; para cerrarlo usa `hide`).
- Si el usuario no es miembro → `404`
  `{"error": "No eres miembro de este muro"}`.

**Request:** sin body.

**Respuesta `200 OK`:** `{ "wall": {...} }` — el muro con el usuario
ya fuera de `members`.

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | El dueño intenta salir de su muro |
| 400 | ID inválido |
| 401 | Sin token |
| 404 | No eres miembro (o el muro no existe) |

**Efecto tras salir:** el muro desaparece del `joined` de
`/walls/mine` y sus posts de `/walls/feed` del usuario que salió.

---

## 5. Quitar a un miembro del muro — `DELETE /walls/:id/members/:userId`

El dueño expulsa a alguien de su muro (ej: un usuario que no
corresponde al curso).

**Reglas:**

- **Solo el `owner`** del muro puede quitar miembros →
  `403 {"error": "Solo el dueño puede quitar miembros"}`.
- El dueño **no puede quitarse a sí mismo** →
  `400 {"error": "El dueño no puede quitarse a sí mismo"}`.
- Si el `userId` no está en `members` →
  `404 {"error": "Ese usuario no es miembro del muro"}`.
- Quita al usuario de `members` (su contenido en el muro se conserva).

**Request:** sin body (el usuario va en la ruta).

**Respuesta `200 OK`:** `{ "wall": {...} }` — el muro sin ese miembro.

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | Dueño intentándose quitar a sí mismo |
| 400 | ID inválido (`id` o `userId`) |
| 401 | Sin token |
| 403 | No eres el dueño |
| 404 | Muro no existe o usuario no es miembro |

---

## Criterios de aceptación (checklist general)

- [ ] Las rutas se registran bajo `/api-backend` y usan `requireAuth`.
- [ ] **Ojo con el orden de rutas:** si defines `GET /walls/:id`
      (o similar), las rutas con segmento fijo (`/mine`, `/feed`)
      deben registrarse ANTES para que Express no las tome como `:id`.
- [ ] La ventana de 5 minutos se valida en el servidor
      (comparando `createdAt` con la fecha actual), no en el frontend.
- [ ] Nunca borres contenido del usuario que sale/es expulsado:
      solo cambia la membresía.
- [ ] Los errores responden `{"error": "mensaje"}` con el código
      correcto según las tablas de arriba.
- [ ] Prueba cada endpoint con dos usuarios distintos (autor/dueño
      vs. otro) para validar los `403`.
