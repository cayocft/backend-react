# Contexto completo: Integración de Cloudflare R2 en el muro privado ("mi mural")

**Rol:** Actúa como un experto en integraciones de Cloudflare R2. Debes implementar el backend y luego generar el prompt final para aplicar el frontend dentro del muro privado.

---

## 1. Visión general y diseño validado

Vamos a agregar un panel lateral estilo **Google Classroom** dentro del muro privado (el que se accede por código de invitación). Solo los miembros del muro pueden subir archivos o enlaces.

- **Temas:** Solo el dueño del muro crea temas. Hay dos tipos:
  1. Tema normal.
  2. Tema con **temporizador** (`closes_at` en UTC): al vencerse el tiempo se bloquean las subidas. Solo el dueño puede editar el temporizador para reactivar la subida de archivos.
- **Archivos y enlaces:** Cualquier integrante (incluido el dueño) puede subir archivos o agregar enlaces dentro de un tema abierto.
- **Metadatos visibles:** Cada ítem muestra nombre, fecha con hora de subida y un **icono elegido según el formato del archivo** (o icono de enlace si es URL).
- **Límite de tamaño:** Definido por la variable de entorno `R2_MAX_UPLOAD_MB`.

## 2. Reglas de negocio y permisos (ya acordadas, no modificar)

### Gestión general
- El dueño del muro **siempre** puede renombrar o eliminar cualquier archivo/enlace, y editar los temporizadores de los temas.
- Al eliminar un archivo se borra tanto el registro en la base de datos como el objeto en R2.

### Botón "Activar gestión" (modo edición de miembros)
- Solo el dueño lo presiona y abre una ventana de **15 minutos** (no requiere confirmación ni otro botón para desactivar).
- Durante esos 15 minutos, cada miembro puede **renombrar y eliminar únicamente los archivos que él mismo subió** (no los de otros).
- Transcurrido el tiempo se desactiva automáticamente y el botón vuelve a estar disponible solo cuando termina el ciclo.
- Implementación sugerida: campo `member_edit_until` (timestamp UTC) en la tabla del muro, validado siempre en backend (`now < member_edit_until` y `item.author_id === user.id`).

### Tema cerrado por temporizador
- Cuando un tema vence, se bloquean nuevas subidas y la gestión de miembros dentro de ese tema (incluso si la ventana de 15 min está activa).
- El dueño conserva todos sus privilegios sobre ese tema y puede editar el temporizador para reabrirlo.

## 3. Arquitectura de almacenamiento en R2 adaptada al muro

- El bucket `mi-mural` es **100% privado** (nada de acceso público ni `r2.dev`).
- Todas las subidas y lecturas pasan por endpoints del backend que validan la membresía del muro antes de generar URLs prefirmadas.
- **Key en R2:** usar UUID inmutable para evitar colisiones y permitir renombrado lógico sin mover objetos:
  `walls/{wallId}/{topicId}/{uuid}-{slugify(nombreOriginal)}` (conservar extensión).
- **Nombre visible:** se guarda en la base de datos, por lo que renombrar solo actualiza la BD.
- **Flujo recomendado:** subida directa desde el navegador usando `POST /api/uploads/presign` → `PUT` a la URL prefirmada → `POST /api/uploads/confirm` (este último ejecuta `HeadObjectCommand` y valida el tamaño real en R2).
- Validar el límite `R2_MAX_UPLOAD_MB` en frontend (UX) y en backend antes de emitir la URL firmada y en el `confirm`.
- Nunca exponer `R2_ACCESS_KEY_ID` ni `R2_SECRET_ACCESS_KEY` al cliente.
- Configurar `Content-Disposition` seguro en las descargas para prevenir XSS por HTML/SVG.

## 4. Modelo de datos orientativo

- **topics**: `id, wall_id, title, kind (normal|timer), closes_at (nullable), created_by, created_at`
- **topic_items**: `id, topic_id, type (file|link), name, file_key (nullable), file_size, mime_type, url (nullable), author_id, created_at`

## 5. Documento técnico base de R2 (generalización a adaptar)

A continuación está el detalle técnico de referencia. Debes implementarlo pero **scoping** todos los endpoints y claves al muro/tema y aplicando las reglas de negocio de arriba.

```text
# TAREA
Integra Cloudflare R2 (almacenamiento de objetos compatible con S3) en un backend existente de Node.js + Express, para el bucket llamado "mi-mural". Implementa subida, descarga y borrado de archivos, con un límite máximo de 10 MB por archivo.

# STACK Y DEPENDENCIAS
- Node.js 20+, ESM (`import`), Express 4.
- Paquetes a instalar: `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `multer`.
- No instales el SDK completo de AWS ni `aws-sdk` v2. No uses `@aws-sdk/lib-storage` (innecesario con archivos ≤10 MB).

# VARIABLES DE ENTORNO (ya existen en el entorno; NO inventes valores)
R2_ACCOUNT_ID=384890fd662784701ec8f70c4018e2bd
R2_ACCESS_KEY_ID=<secret>
R2_SECRET_ACCESS_KEY=<secret>
R2_BUCKET=mi-mural
R2_MAX_UPLOAD_MB=10
R2_PRESIGN_EXPIRES=3600
R2_PUBLIC_BASE_URL=            # vacío por ahora; puede no existir

Reglas:
- Crea/actualiza `.env.example` con los nombres y valores de ejemplo (sin secretos reales).
- Asegura que `.env` esté en `.gitignore`.
- Valida al arrancar que las 4 variables obligatorias existan; si falta alguna, lanza un error claro y termina el proceso.
- NUNCA expongas `R2_SECRET_ACCESS_KEY` ni `R2_ACCESS_KEY_ID` al cliente. No uses prefijos `VITE_` ni `NEXT_PUBLIC_`.

# CLIENTE S3 (archivo src/lib/r2.js)
- `S3Client` con `region: "auto"`, `endpoint: https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credenciales desde env.
- Exporta una única instancia reutilizable (no crees un cliente por request).
- Exporta helpers: `putObject`, `getPresignedPutUrl`, `getPresignedGetUrl`, `deleteObject`, `headObject`.

# ENDPOINTS REQUERIDOS
1) POST /api/files  (multipart/form-data, campo "file")
   - Flujo: multer (memoryStorage, `limits.fileSize = R2_MAX_UPLOAD_MB * 1024 * 1024`, `limits.files = 1`) → `PutObjectCommand` → respuesta 201.
   - Key: `uploads/${YYYY}/${MM}/${uuid}-${slugify(originalname)}` (conserva la extensión original).
   - Envía `ContentType` con el MIME real del archivo.
   - Respuesta: `{ key, size, contentType, url }` donde `url` es una URL prefirmada de descarga (o `${R2_PUBLIC_BASE_URL}/${key}` si esa variable está definida).

2) POST /api/uploads/presign
   - Body JSON: `{ filename, contentType, size }`.
   - Valida: `size` numérico, `> 0` y `<= R2_MAX_UPLOAD_MB * 1024 * 1024`; `contentType` dentro de la allowlist. Si falla → 413 o 415 con mensaje claro.
   - Devuelve `{ url, key, expiresIn }` con `PutObjectCommand` firmado incluyendo `ContentType` (así el cliente está obligado a enviar el mismo header) y `expiresIn = R2_PRESIGN_EXPIRES`.

3) GET /api/files/:key/url
   - Devuelve `{ url }` con `GetObjectCommand` prefirmado y expiración de `R2_PRESIGN_EXPIRES`.

4) GET /api/files/:key
   - Descarga en streaming desde R2 (no cargues el archivo completo en memoria): usa `GetObjectCommand`, pipe del `Body` a `res`, y propaga `Content-Type`, `Content-Length` y `ETag`.

5) DELETE /api/files/:key
   - `DeleteObjectCommand`, responde 204.

6) GET /api/files
   - `ListObjectsV2Command` con paginación por `ContinuationToken`; devuelve `{ objects: [{ key, size, lastModified, etag }], truncated }`.

# VALIDACIÓN Y SEGURIDAD
- Allowlist de MIME por defecto: image/jpeg, image/png, image/webp, image/gif, application/pdf. Rechaza el resto con 415.
- Sanitiza `key` en TODAS las rutas que lo reciben: rechaza `..`, barras iniciales, backslashes y caracteres no UTF-8 válidos. No permitas que un cliente lea o borre fuera del prefijo permitido.
- Verificación posterior a la subida prefirmada: en un endpoint `POST /api/uploads/confirm` recibe `{ key }`, ejecuta `HeadObjectCommand` y si `ContentLength > R2_MAX_UPLOAD_MB * 1024 * 1024`, borra el objeto y responde 413. (Una URL prefirmada de PutObject no impone límite de tamaño; esta comprobación es obligatoria.)
- Manejo de errores centralizado: mapea `LIMIT_FILE_SIZE` → 413; `NoSuchKey`/404 de R2 → 404; `AccessDenied` → 500 con log (nunca filtres detalles de credenciales al cliente); resto → 500 con mensaje genérico y log estructurado.
- No registres en logs el contenido del archivo ni las credenciales.

# RESTRICCIONES DE PLATAFORMA (no las contradigas)
- Las URLs prefirmadas SOLO funcionan contra el endpoint S3 (`<account>.r2.cloudflarestorage.com`). Nunca las generes contra un dominio personalizado ni contra `r2.dev`.
- El bucket está en clase de almacenamiento Standard. No configures reglas de ciclo de vida hacia Infrequent Access.
- No uses el subdominio `r2.dev` para servir archivos en producción.
- No implementes multipart upload: con 10 MB máximo, un `PutObject` simple es suficiente.

# CORS (documenta, no lo ejecutes)
Genera un archivo `docs/r2-cors.json` con la política CORS del bucket para subidas directas desde el navegador, restringida al origen de la app:
[{"AllowedOrigins":["https://TU_DOMINIO"],"AllowedMethods":["PUT","GET"],"AllowedHeaders":["Content-Type"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]
Incluye en `docs/r2-setup.md` los pasos manuales: crear el token de API de R2 con permiso "Object Read & Write" limitado al bucket `mi-mural`, y aplicar esta política CORS desde el dashboard.

# ESTRUCTURA ESPERADA
src/lib/r2.js          # cliente y helpers
src/config.js          # validación de env
src/routes/files.js    # endpoints 1-6
src/middleware/errors.js
docs/r2-setup.md
docs/r2-cors.json
.env.example

# CRITERIOS DE ACEPTACIÓN
- `npm start` falla con mensaje explícito si falta una variable obligatoria.
- Subir un archivo de 9 MB por POST /api/files devuelve 201 y el objeto existe en R2.
- Subir un archivo de 11 MB devuelve 413 y NO crea objeto en R2.
- Un `contentType` no permitido devuelve 415.
- Una `key` con `../` devuelve 400.
- GET /api/files/:key devuelve el archivo con su Content-Type correcto y sin cargarlo entero en memoria.
- DELETE /api/files/:key devuelve 204 y el objeto deja de existir.
- GET /api/files pagina correctamente con más de 1000 objetos.
- Ninguna respuesta HTTP contiene credenciales ni stack traces.
- Añade tests con Vitest + supertest cubriendo los casos anteriores, mockeando el cliente S3.

# ENTREGABLE
Implementa el código completo, ejecuta los tests y resume al final: archivos creados, decisiones tomadas y cualquier paso manual pendiente (token de API y CORS).
```

## 6. Pregunta pendiente a confirmar con el usuario

- **Tipos de archivo permitidos (allowlist):** ¿Mantenemos solo `jpeg, png, webp, gif, pdf` o ampliamos a formatos estilo Classroom (ej. Word, Excel, PowerPoint, TXT, CSV, ZIP)?

## 7. Entregables esperados en esta sesión

1. Implementación completa del backend con tests (Vitest + supertest, mockeando S3).
2. Documentación `docs/r2-setup.md` y `docs/r2-cors.json`.
3. Resumen final con pasos manuales pendientes.
4. **Al finalizar el backend, generar el prompt detallado para que el frontend aplique el panel lateral estilo Classroom dentro del muro privado** respetando todas las reglas de negocio de la sección 2.
