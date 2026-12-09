import 'dotenv/config';

// Centraliza todas las variables de entorno en un solo lugar.
// Así el resto del código no depende de process.env directamente.
export const config = {
  port: Number(process.env.PORT) || 3000,
  apiPrefix: process.env.API_PREFIX || '/api-backend',
  jwtSecret: process.env.JWT_SECRET || 'secreto-inseguro-solo-desarrollo',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/backend-cft',

  // Cloudflare R2 (bucket privado "mi-mural")
  r2: {
    accountId: process.env.R2_ACCOUNT_ID,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucket: process.env.R2_BUCKET || 'mi-mural',
    maxUploadBytes:
      (Number(process.env.R2_MAX_UPLOAD_MB) || 10) * 1024 * 1024,
    presignExpires: Number(process.env.R2_PRESIGN_EXPIRES) || 3600,
    publicBaseUrl: process.env.R2_PUBLIC_BASE_URL || '',
  },

  // Cuotas de subida al muro (todas obligatorias, numéricas)
  upload: {
    maxFilesPerUser: Number(process.env.UPLOAD_MAX_FILES_PER_USER),
    windowHours: Number(process.env.UPLOAD_WINDOW_HOURS),
    pendingTtlMinutes: Number(process.env.UPLOAD_PENDING_TTL_MINUTES),
    topicMaxFilesPerUser: Number(process.env.TOPIC_MAX_FILES_PER_USER),
    wallMaxFiles: Number(process.env.WALL_MAX_FILES),
    wallMaxBytes: Number(process.env.WALL_MAX_BYTES),
  },
};

// Valida que existan las variables obligatorias de R2.
// Se llama al arrancar (index.js): si falta alguna, lanza un
// error claro y el proceso termina antes de aceptar peticiones.
export function validateR2Config() {
  const missing = [
    ['R2_ACCOUNT_ID', config.r2.accountId],
    ['R2_ACCESS_KEY_ID', config.r2.accessKeyId],
    ['R2_SECRET_ACCESS_KEY', config.r2.secretAccessKey],
    ['R2_BUCKET', process.env.R2_BUCKET],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new Error(
      `Faltan variables de entorno obligatorias de R2: ${missing.join(', ')}. ` +
        'Revisa .env (ver .env.example).',
    );
  }

  // Cuotas: todas obligatorias y deben ser números positivos.
  const quotas = [
    ['UPLOAD_MAX_FILES_PER_USER', config.upload.maxFilesPerUser],
    ['UPLOAD_WINDOW_HOURS', config.upload.windowHours],
    ['UPLOAD_PENDING_TTL_MINUTES', config.upload.pendingTtlMinutes],
    ['TOPIC_MAX_FILES_PER_USER', config.upload.topicMaxFilesPerUser],
    ['WALL_MAX_FILES', config.upload.wallMaxFiles],
    ['WALL_MAX_BYTES', config.upload.wallMaxBytes],
  ];
  const invalid = quotas
    .filter(([, v]) => !Number.isFinite(v) || v <= 0)
    .map(([name]) => name);

  if (invalid.length > 0) {
    throw new Error(
      `Variables de cuota ausentes o no numéricas: ${invalid.join(', ')}. ` +
        'Revisa .env (ver .env.example).',
    );
  }
}
