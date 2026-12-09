import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';

// Cliente S3 apuntando a Cloudflare R2 (API compatible con S3).
// Una sola instancia reutilizable para todo el proceso: el SDK
// mantiene su propio pool de conexiones HTTP.
// Las credenciales NUNCA salen del servidor: solo se usan aquí
// para firmar URLs y operar contra el bucket privado.
// Sin fallback: validateR2Config() es la única puerta y corre
// antes de levantar el servidor.
export const r2 = new S3Client({
  region: 'auto',
  endpoint: `https://${config.r2.accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: config.r2.accessKeyId,
    secretAccessKey: config.r2.secretAccessKey,
  },
});

const bucket = () => config.r2.bucket;

// URL prefirmada de SUBIDA (PUT directo desde el navegador).
// Se firma incluyendo ContentType: el cliente queda obligado a
// subir con el mismo header, si no la firma no calza.
export function getPresignedPutUrl(key, contentType) {
  return getSignedUrl(
    r2,
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      ContentType: contentType,
    }),
    { expiresIn: config.r2.presignExpires },
  );
}

// URL prefirmada de DESCARGA. ResponseContentDisposition fuerza
// "attachment" con el nombre visible: así un HTML/SVG subido por
// un alumno se descarga en vez de ejecutarse en el navegador (XSS).
export function getPresignedGetUrl(key, downloadName) {
  return getSignedUrl(
    r2,
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentDisposition: contentDisposition(downloadName),
    }),
    { expiresIn: config.r2.presignExpires },
  );
}

// Metadata del objeto (tamaño real, MIME real). Lanza NoSuchKey
// si no existe — se usa en el confirm posterior a la subida.
export function headObject(key) {
  return r2.send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
}

export function deleteObject(key) {
  return r2.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

// Content-Disposition seguro: filename ASCII de respaldo +
// filename* UTF-8 (RFC 5987) para nombres con tildes/ñ/emojis.
// RFC 5987: en filename* también se escapan ' ( ) * que
// encodeURIComponent deja pasar pero no son attr-char válidos.
function contentDisposition(filename) {
  const safe = (filename || 'archivo').replace(/[\r\n"\\]/g, '_');
  const fallback = safe.replace(/[^\x20-\x7E]/g, '_');
  const encoded = encodeURIComponent(safe).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
