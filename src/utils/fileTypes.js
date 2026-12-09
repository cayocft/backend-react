import crypto from 'node:crypto';
import path from 'node:path';

// Tipos de archivo permitidos en el muro (estilo Classroom):
// material académico y de trabajo. Se valida por EXTENSIÓN porque
// los navegadores reportan MIME inconsistentes en formatos raros
// (.dwg, .sql, .rar suelen llegar como application/octet-stream
// o vacío). Las imágenes además se aceptan por MIME image/*.

// Extensiones bloqueadas aunque el cliente las pida: ejecutables
// y scripts de sistema, que no aportan nada en un muro de clases
// y son el vector típico de malware entre alumnos.
const BLOCKED_EXTENSIONS = new Set([
  'exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'pif', 'ps1', 'vbs',
  'vbe', 'jse', 'wsf', 'wsh', 'dll', 'sys', 'apk', 'dmg', 'iso',
  'jar', 'reg', 'lnk', 'inf', 'cab',
]);

// Formatos habituales en contexto académico/laboral.
const ALLOWED_EXTENSIONS = new Set([
  // Imágenes (todas las comunes)
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'ico', 'tif', 'tiff', 'heic', 'heif', 'avif',
  // Documentos y ofimática
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'odt', 'ods', 'odp', 'rtf', 'txt', 'csv', 'md',
  // Comprimidos
  'zip', 'rar', '7z', 'tar', 'gz', 'bz2',
  // Diseño y CAD
  'dwg', 'dxf', 'dwt', 'rvt', 'skp', 'step', 'stp', 'iges', 'igs',
  // Texto/código frecuente en clases
  'html', 'htm', 'css', 'js', 'ts', 'json', 'xml', 'yml', 'yaml',
  'sql', 'py', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'php', 'rb',
  'go', 'rs', 'kt', 'swift', 'sh', 'log', 'ini', 'cfg', 'env',
  // Audio/video liviano (pautas, presentaciones grabadas)
  'mp3', 'wav', 'ogg', 'mp4', 'webm', 'mov',
]);

export function fileExtension(filename) {
  return path.extname(filename ?? '').slice(1).toLowerCase();
}

// ¿Se acepta este archivo? Por extensión, o por MIME image/*
// (cubre formatos de imagen nuevos que no estén en la lista).
export function isAllowedFile(filename, contentType) {
  const ext = fileExtension(filename);
  if (BLOCKED_EXTENSIONS.has(ext)) return false;
  if (ALLOWED_EXTENSIONS.has(ext)) return true;
  return typeof contentType === 'string' && contentType.startsWith('image/');
}

// "Informe Final (v2).PDF" → "informe-final-v2.pdf"
// Conserva la extensión original en minúscula.
export function slugifyFilename(filename) {
  const ext = fileExtension(filename);
  const base = path
    .basename(filename ?? 'archivo', path.extname(filename ?? ''))
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'archivo';
  return ext ? `${base}.${ext}` : base;
}

// Key inmutable en R2: el UUID evita colisiones y permite
// renombrar el ítem en la BD sin mover el objeto.
//   walls/{wallId}/topics/{topicId}/{uuid}-{nombre-slug}
export function buildFileKey(wallId, topicId, filename) {
  return `walls/${wallId}/topics/${topicId}/${crypto.randomUUID()}-${slugifyFilename(filename)}`;
}

// Sanitiza una key recibida del cliente: debe quedar dentro del
// prefijo del tema (terminado en "/" para que un tema "BX" no
// cuela por el prefijo de "B") y sin trucos de path traversal.
export function isKeyInsidePrefix(key, wallId, topicId) {
  const prefix = `walls/${wallId}/topics/${topicId}/`;
  return (
    typeof key === 'string' &&
    key.startsWith(prefix) &&
    !key.includes('..') &&
    !key.includes('\\') &&
    !key.startsWith('/') &&
    /^[\x20-\x7E]+$/.test(key)
  );
}

// Solo http/https: rechaza javascript:, data:, vbscript: y URLs
// malformadas. Protege los enlaces de tema contra XSS almacenado.
export function isSafeUrl(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
