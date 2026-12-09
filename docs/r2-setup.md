# Configuración de Cloudflare R2 — bucket `mi-mural`

El bucket es **100% privado**: todo el acceso (subida y descarga) pasa por
endpoints del backend que validan la membresía del muro y devuelven URLs
prefirmadas. No se usa `r2.dev` ni acceso público.

## 1. Token de API (manual, una sola vez)

1. Cloudflare Dashboard → **R2 → Manage R2 API Tokens → Create API token**.
2. Permiso: **Object Read & Write**.
3. Scope: limitar al bucket **`mi-mural`** (no "all buckets").
4. Copiar `Access Key ID` y `Secret Access Key` al `.env`:

   ```
   R2_ACCOUNT_ID=<account id del dashboard>
   R2_ACCESS_KEY_ID=<access key>
   R2_SECRET_ACCESS_KEY=<secret>
   R2_BUCKET=mi-mural
   R2_MAX_UPLOAD_MB=20
   ```

   Sin estas 4 obligatorias el servidor **no arranca** (`validateR2Config`).
   Nunca exponer las keys al frontend ni commitear `.env`.

## 2. Política CORS del bucket (manual, una sola vez)

La subida es directa navegador → R2 (`PUT` a URL prefirmada), así que el
bucket debe aceptar requests cross-origin solo desde la app:

1. R2 → bucket `mi-mural` → **Settings → CORS Policy → Add CORS policy**.
2. Pegar el contenido de [`r2-cors.json`](./r2-cors.json) y ajustar
   `AllowedOrigins` al dominio real del frontend (mantener
   `http://localhost:5173` para desarrollo con Vite).
3. `AllowedHeaders: ["Content-Type"]` es obligatorio: la URL prefirmada
   se firma incluyendo el `Content-Type`, y el navegador debe poder
   enviar ese header en el PUT.

## 3. Flujo de subida (implementado)

```
POST /walls/:wallId/topics/:topicId/items/presign   → { url, key, expiresIn }
PUT  <url>  (directo a R2, con el mismo Content-Type declarado)
POST /walls/:wallId/topics/:topicId/items/confirm   → verifica HeadObject y crea el ítem
```

El `confirm` vuelve a validar el tamaño real en R2 (una URL prefirmada de
PUT no impone límite) y borra el objeto si excede `R2_MAX_UPLOAD_MB`.

## 4. Red de seguridad: regla de ciclo de vida (manual, opcional)

Las reservas `pending` se limpian solas por TTL en Mongo, pero el objeto
subido a R2 puede quedar huérfano si el cliente hizo el PUT y nunca
confirmó. Como segunda red de seguridad, crear en el dashboard una
regla de ciclo de vida para el prefijo `tmp/` (borrado a 1 día) si en el
futuro se usa un staging temporal, y/o ejecutar periódicamente:

```
npm run cleanup:orphans            # lista objetos sin referencia (dry-run)
node scripts/cleanupOrphans.js --apply   # los borra de verdad
```

El script compara los objetos bajo `walls/` contra `TopicItem.fileKey`
y las reservas `pending` de Mongo.

## 5. Notas de plataforma

- Las URLs prefirmadas solo funcionan contra
  `<account>.r2.cloudflarestorage.com` — nunca contra un dominio propio.
- Bucket en clase Standard; sin reglas de ciclo de vida.
- Sin multipart upload: con ≤ 20 MB alcanza un `PutObject` simple.
- Las descargas se sirven con `Content-Disposition: attachment` para que
  archivos HTML/SVG se descarguen en vez de ejecutarse (anti-XSS).
