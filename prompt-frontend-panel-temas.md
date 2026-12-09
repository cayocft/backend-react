# Prompt: Panel de Temas estilo Google Classroom (mobile-first) en el muro privado

**Rol:** Actúa como un experto en frontend React con foco en UX móvil. Implementa
dentro de la vista del **muro privado** (el que se accede con código de invitación)
un **panel de "Temas" estilo Google Classroom**, optimizado para celulares y
conectado a los endpoints ya implementados en el backend.

---

## 1. Contexto y objetivo

El backend ya expone una API de temas e ítems (archivos en Cloudflare R2 +
enlaces) bajo el prefijo de la API (ej. `/api-backend`). Todas las rutas
requieren `Authorization: Bearer <JWT>` y el backend valida membresía del muro.

Se quiere un panel de materiales del muro:

- **Desktop:** panel lateral fijo a la derecha (~340-380px).
- **Mobile (prioridad):** el panel se abre como **bottom-sheet / pantalla
  completa deslizable** desde un botón flotante (FAB) o pestaña "Temas",
  con gesto de cierre hacia abajo si es viable.
- Lista de **temas** creados por el dueño, cada uno con sus **ítems**
  (archivos y enlaces), del más reciente al más antiguo.
- Cada ítem muestra: **icono según formato**, nombre, fecha con hora, autor
  y tamaño (si es archivo).
- Tap en archivo → descarga vía URL prefirmada. Tap en enlace → abre en
  pestaña nueva.

## 2. Contrato del backend (ya implementado, no modificar)

```ts
// GET /walls/:wallId → { wall } — incluye owner, members y memberEditUntil (ISO|null)
// GET /walls/:wallId/topics → { topics: Topic[] }  (ítems ya vienen anidados)

interface Topic {
  id: string;
  wall: string;
  title: string;
  kind: 'normal' | 'timer';
  closesAt: string | null;   // ISO UTC
  closed: boolean;           // calculado por el backend — ÚSALO, no recalcules
  createdBy: string;
  createdAt: string;
  items: TopicItem[];        // más reciente primero
}

interface TopicItem {
  id: string;
  topic: string;
  type: 'file' | 'link';
  name: string;              // nombre visible (renombrable)
  fileKey: string | null;
  fileSize: number | null;   // bytes → mostrar formateado (KB/MB)
  mimeType: string | null;
  url: string | null;        // solo type 'link'
  author: { id: string; name: string; lastName: string };
  createdAt: string;
}
```

### Endpoints (todos bajo `/walls/:wallId/topics`)

```
POST   /                             { title, kind, closesAt? }        owner
GET    /                             → { topics }                      miembros
PATCH  /:topicId                     { title?, kind?, closesAt? }      owner
DELETE /:topicId                                                     owner

POST   /walls/:wallId/manage         → { memberEditUntil }             owner (ventana 15 min)

POST   /:topicId/items/links         { name, url }                     miembro
POST   /:topicId/items/presign       { filename, contentType, size }   → { url, key, expiresIn, reservationId }
POST   /:topicId/items/confirm       { key, name? }                    → { item }
GET    /:topicId/items/quota         → { used, limit, remaining, resetsAt, wallFiles, wallBytes }
GET    /:topicId/items?limit&cursor  → { items, nextCursor }           miembro
PATCH  /:topicId/items/:itemId       { name }                          permisos (ver §5)
DELETE /:topicId/items/:itemId                                         permisos (ver §5)
GET    /:topicId/items/:itemId/url   → { url, expiresIn? }             miembro
```

**Errores a mapear en la UI:**
`400` validación · `403` sin permiso · `404` no existe · `409` ventana de
gestión ya activa O subida sin reserva/ya confirmada · `413` archivo
supera el límite · `415` tipo no permitido · `423` tema cerrado por
temporizador · `429` cuota de subida alcanzada (ver §3.1).

## 3. Flujo de subida de archivo (OBLIGATORIO)

El archivo **nunca pasa por el backend**: va directo del navegador a R2.

```ts
// 1) Validar en cliente primero (UX): size <= 20 MB (R2_MAX_UPLOAD_MB actual)
if (file.size > 20 * 1024 * 1024) { toast('El archivo supera los 20 MB'); return; }

// 2) Pedir URL prefirmada
const { url, key } = await api.post(
  `/walls/${wallId}/topics/${topicId}/items/presign`,
  { filename: file.name, contentType: file.type || 'application/octet-stream', size: file.size });

// 3) PUT directo a R2 con EL MISMO Content-Type declarado en presign
//    (si difiere, R2 rechaza la firma)
await fetch(url, { method: 'PUT', body: file,
  headers: { 'Content-Type': file.type || 'application/octet-stream' } });

// 4) Confirmar → el backend verifica el tamaño real en R2 y crea el ítem
await api.post(`/walls/${wallId}/topics/${topicId}/items/confirm`, { key });
```

- Mostrar progreso real con `XMLHttpRequest` (`upload.onprogress`) o barra
  indeterminada mínima. En móvil la subida puede ser lenta: mantener la UI
  responsive y permitir cancelar.
- Manejar `413`/`415` con toast claro en español.

### 3.1 Cuotas de subida (obligatorio en la UI)

El backend limita subidas por usuario/ventana, por tema y por muro:

- **`presign`/`confirm` pueden responder `429`** con body
  `{ error, reason, limit, windowHours, resetsAt }` + header `Retry-After`.
  - `reason`: `'user_limit'` (cupos de la ventana), `'topic_limit'`
    (tope propio en el tema), `'wall_limit'` (muro lleno en archivos/bytes).
  - Mostrar toast: "Límite de subidas alcanzado — se reinicia a las HH:mm"
    (de `resetsAt`) y **deshabilitar "Subir archivo"** hasta esa fecha.
- **`GET /:topicId/items/quota`** → `{ used, limit, remaining, resetsAt,
  wallFiles, wallBytes }`: llámalo al abrir el panel para mostrar un badge
  "X de Y subidas disponibles" y deshabilitar la subida si `remaining === 0`.
- **`confirm` puede responder `409`** "Subida no autorizada o ya confirmada":
  tratar como subida inválida → refrescar la lista y avisar.
- Enlaces: el backend solo acepta `http(s)` — pre-valida el protocolo en el
  formulario para no depender del 400.

## 4. Reglas de negocio en la UI (respetar a pie de letra)

### 4.1 Permisos por rol

**Owner** (`wall.owner === userId`):
- Ve "Nuevo tema" (botón en header del panel).
- Menú ⋮ en cada tema: renombrar, configurar temporizador (`PATCH` con
  `kind`/`closesAt`), eliminar tema.
- Puede renombrar/eliminar **cualquier ítem, siempre** (incluso en temas cerrados).
- Ve el botón **"Activar gestión"**.

**Miembro (no owner):**
- Ve "Subir archivo" / "Agregar enlace" **solo en temas abiertos**.
- Solo puede renombrar/eliminar **ítems que él mismo subió**
  (`item.author.id === userId`) y **solo mientras la ventana de gestión
  esté activa** (`memberEditUntil` en futuro).
- Fuera de la ventana no ve opciones de edición en ningún ítem.

### 4.2 Botón "Activar gestión" (solo owner)

- `POST /walls/:wallId/manage` → abre ventana de **15 minutos**. No hay botón
  de desactivar: expira sola.
- Mientras esté activa: mostrar countdown visible **"Gestión activa — mm:ss"**
  (en el header del panel). Al llegar a 0 el botón se rehabilita solo.
- Si responde `409`, tomar `memberEditUntil` de la respuesta para sincronizar
  el countdown (por si se activó desde otro dispositivo).
- El estado inicial se lee de `GET /walls/:wallId` → `wall.memberEditUntil`.

### 4.3 Tema cerrado por temporizador (`topic.closed === true`)

- Badge **"Cerrado"** + fecha `closesAt` formateada.
- Ocultar/deshabilitar "Subir archivo", "Agregar enlace" y las opciones de
  edición de miembros en ese tema (el backend devuelve `423` de todas formas).
- El owner mantiene todos sus privilegios y puede reabrir editando `closesAt`
  a una fecha futura (en el menú ⋮ del tema, "Editar temporizador" con
  datetime picker).

## 5. UI mobile-first (requisitos de esta iteración)

- **Diseño mobile-first real:** estructura y estilos pensados primero para
  360px de ancho; desktop como mejora progresiva.
- **Touch targets ≥ 44px** en botones, menús y filas de ítems.
- En móvil el panel es **bottom-sheet a pantalla casi completa** (85-95dvh)
  con handle de arrastre, o vista tipo drawer; en desktop panel lateral.
- Respetar **safe-area** (notch/barra de gestos): `env(safe-area-inset-bottom)`
  en el FAB y en el footer del sheet.
- Fila de ítem compacta: `icono | nombre (1 línea, ellipsis) | meta (autor ·
  fecha · tamaño) | ⋮`. El ⋮ abre **action sheet** (menú desde abajo) en
  móvil, dropdown en desktop.
- Input de archivo: `<input type="file">` estándar (sin `capture` para no
  forzar cámara); acepta cualquier formato permitido.
- Fechas relativas en español ("hoy 14:32", "ayer", "12 mar 15:20") para
  ahorrar espacio; tooltip/título con fecha completa.
- Evitar hover-dependencias: todas las acciones accesibles por tap.
- Skeleton loaders en la carga inicial del panel; empty-state amigable
  ("Aún no hay temas" / "Tema sin materiales").
- Toasts no bloqueantes abajo, sobre el safe-area.

## 6. Iconos por formato (`type: 'file'`)

Mapear por **extensión de `name`** (fallback `mimeType`):

| Grupo | Extensiones |
|---|---|
| PDF | pdf |
| Word | doc, docx, odt, rtf |
| Excel | xls, xlsx, ods, csv |
| PowerPoint | ppt, pptx, odp |
| Imagen | jpg, jpeg, png, webp, gif, bmp, svg, heic, avif… |
| Comprimido | zip, rar, 7z, tar, gz |
| CAD/Diseño | dwg, dxf, skp, rvt, step, stp |
| Código/texto | txt, md, sql, html, css, js, ts, py, java, json, xml… |
| Audio/Video | mp3, wav, ogg, mp4, webm, mov |
| Enlace | type `'link'` → icono de enlace |
| Genérico | cualquier otro |

## 7. Descarga y apertura

- Ítem `file`: `GET .../items/:itemId/url` → `window.open(url, '_blank')`
  o `<a href download>`. El backend ya fuerza `Content-Disposition:
  attachment`, así que HTML/SVG se descargan y **no se ejecutan** (anti-XSS).
- Ítem `link`: `window.open(item.url, '_blank', 'noopener,noreferrer')`.
- En móvil, `window.open` dentro del handler del tap para no ser bloqueado
  como popup: pide la URL prefirmada y ábrela inmediatamente (si la llamada
  es lenta, abrir una pestaña `about:blank` primero y asignarle `location`
  cuando llegue la URL es un patrón aceptable).

## 8. Estado y refresco

- Tras crear/editar/borrar temas o ítems: refetch de
  `GET /walls/:wallId/topics` o actualización optimista consistente.
- Un solo fetch inicial: los ítems ya vienen anidados en cada tema.
- Mantener `memberEditUntil` en el estado del muro; recalcular permisos de
  edición derivándolo (no duplicar la lógica de negocio).

## 9. Criterios de aceptación

1. En 360px de ancho todo el flujo (ver temas, subir, descargar, gestionar)
   es usable sin scroll horizontal ni targets < 44px.
2. Un miembro no-owner **no ve** "Nuevo tema" ni "Activar gestión".
3. Subir un archivo ≤ 20 MB muestra progreso y aparece en el tema al
   confirmar; > 20 MB se rechaza antes de subir con mensaje claro.
4. Tema vencido: sin botones de subida/gestión para miembros; badge "Cerrado";
   el owner puede reabrirlo editando `closesAt`.
5. Con la ventana activa, un miembro solo ve opciones de editar **sus** ítems;
   el countdown se muestra y expira solo.
6. El owner siempre ve opciones completas sobre temas e ítems.
7. Descargar un archivo abre la URL prefirmada y baja como attachment;
   los enlaces abren en pestaña nueva.
