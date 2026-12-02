# Tarea 2 — Buscar y seguir amigos

Implementa los **4 endpoints** descritos abajo. Cada uno tiene su
ruta, reglas de negocio, respuestas esperadas y errores — síguelos
exactamente para que tu API sea compatible con la del proyecto.

## Contexto

- Base de rutas: `/api-backend`
- Todos los endpoints **requieren token JWT**:
  `Authorization: Bearer <token>` (middleware `requireAuth`).
- El usuario logueado se toma **del token** (`req.user.sub`), nunca
  del body ni de query params.
- Modelo involucrado: `User` — debes **agregarle dos campos**:

  ```js
  following: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', default: [] }],
  followers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', default: [] }],
  ```

  (mismo patrón que `members` en `Wall`). `following` = a quiénes
  sigo yo; `followers` = quiénes me siguen a mí.

## Resumen

| # | Método | Ruta | Qué hace |
| --- | --- | --- | --- |
| 1 | GET | `/users/search?q=<texto>` | Buscar usuarios sin exponer el correo |
| 2 | POST | `/users/:id/follow` | Seguir a un usuario |
| 3 | DELETE | `/users/:id/follow` | Dejar de seguir |
| 4 | GET | `/users/me/following` | Lista de usuarios que sigo |

**Regla de privacidad transversal:** ninguna respuesta de estos
endpoints puede incluir `email` ni `rut`. Para eso usa
`.select('name lastName')` (y en `populate`, `select: 'name lastName'`).

---

## 1. Buscar usuarios — `GET /users/search?q=<texto>`

Busca "amigos" por nombre, apellido, nombre + apellido combinado, o
correo electrónico. Aunque el correo se puede **buscar**, nunca se
**devuelve** en la respuesta.

**Reglas:**

- Requiere token (la búsqueda de personas es solo para usuarios
  logueados).
- `q` mínimo **2 caracteres** → si no, `400`
  `{"error": "Ingresa al menos 2 caracteres para buscar"}`.
- La búsqueda es **insensible a mayúsculas** y cubre: `name`,
  `lastName`, `name + ' ' + lastName` concatenado, y `email`
  (coincidencia parcial).
- Devuelve **máximo 20 resultados**.
- **No incluir** al usuario que busca en los resultados
  (`_id: { $ne: req.user.sub }`).
- Respuesta: solo `{ id, name, lastName }` por usuario — **sin email
  ni rut**.

**Respuesta `200 OK`:**

```json
{
  "users": [
    { "id": "6afc57ea...", "name": "Docente", "lastName": "Prueba" }
  ]
}
```

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | `q` vacío o de 1 carácter |
| 401 | Sin token |

---

## 2. Seguir a un usuario — `POST /users/:id/follow`

**Reglas:**

- Agrega `:id` al `following` del usuario logueado **y** al usuario
  logueado en el `followers` del usuario seguido (relación en ambos
  documentos).
- **No se puede seguir a uno mismo** → `400`
  `{"error": "No puedes seguirte a ti mismo"}`.
- Si ya lo sigue → `409` `{"error": "Ya sigues a este usuario"}`.
- Si el usuario no existe → `404` `{"error": "Usuario no encontrado"}`.
- Usa `$addToSet` en vez de `$push` para no duplicar.

**Request:** sin body.

**Respuesta `200 OK`:**

```json
{
  "following": true,
  "followersCount": 3
}
```

`followersCount` = cantidad de seguidores que tiene el usuario
seguido tras la operación.

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | Seguirse a sí mismo |
| 400 | ID inválido |
| 401 | Sin token |
| 404 | Usuario no existe |
| 409 | Ya lo sigues |

---

## 3. Dejar de seguir — `DELETE /users/:id/follow`

**Reglas:**

- Quita `:id` del `following` propio **y** al usuario logueado del
  `followers` del otro (usa `$pull` en ambos).
- Si no lo estaba siguiendo → `409`
  `{"error": "No sigues a este usuario"}`.
- Si el usuario no existe → `404`.

**Request:** sin body.

**Respuesta `200 OK`:**

```json
{
  "following": false,
  "followersCount": 2
}
```

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 400 | ID inválido |
| 401 | Sin token |
| 404 | Usuario no existe |
| 409 | No lo estabas siguiendo |

---

## 4. Mis seguidos — `GET /users/me/following`

Devuelve la lista de usuarios que el usuario logueado sigue
("mis amigos").

**Reglas:**

- Solo el autenticado ve **su propia** lista — no hay versión pública
  de "a quiénes sigue otro".
- Hacer `populate` de `following` con `select: 'name lastName'`.
- Respuesta: array de `{ id, name, lastName }` — sin email ni rut.

**Respuesta `200 OK`:**

```json
{
  "following": [
    { "id": "...", "name": "Ana", "lastName": "Pérez" }
  ]
}
```

**Errores esperados:**

| Código | Caso |
| --- | --- |
| 401 | Sin token |

---

## Criterios de aceptación (checklist general)

- [ ] Los campos `following` y `followers` existen en el modelo `User`.
- [ ] **Ojo con el orden de rutas:** `GET /users/search` y
      `GET /users/me/following` deben registrarse **ANTES** de
      `GET /users/:id` — si no, Express toma `search` y `me` como
      `:id` y responde "ID inválido".
- [ ] Todas las rutas usan `requireAuth` — ninguna de estas
      operaciones es pública.
- [ ] Ninguna respuesta expone `email` ni `rut`
      (`.select('name lastName')` / `populate` con `select`).
- [ ] La relación se mantiene en ambos documentos: `following` del
      que sigue + `followers` del seguido (con `$addToSet`/`$pull`).
- [ ] Los errores responden `{"error": "mensaje"}` con el código
      correcto según las tablas de arriba.
- [ ] Prueba con dos usuarios: seguir, verificar la lista, dejar de
      seguir, verificar que desaparece.

## Pruebas rápidas

```bash
# 1. Login de dos usuarios distintos → TOKEN_A y TOKEN_B
# 2. B busca a A
curl "http://localhost:3000/api-backend/users/search?q=ana" \
  -H "Authorization: Bearer $TOKEN_B"
# 3. B sigue a A
curl -X POST http://localhost:3000/api-backend/users/<ID_A>/follow \
  -H "Authorization: Bearer $TOKEN_B"
# 4. B revisa su lista
curl http://localhost:3000/api-backend/users/me/following \
  -H "Authorization: Bearer $TOKEN_B"
# 5. B deja de seguir
curl -X DELETE http://localhost:3000/api-backend/users/<ID_A>/follow \
  -H "Authorization: Bearer $TOKEN_B"
# 6. Sin token todo debe dar 401
curl http://localhost:3000/api-backend/users/search?q=ana   # → 401
```
