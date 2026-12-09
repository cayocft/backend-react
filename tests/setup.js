// Variables de entorno para tests: deben existir ANTES de que
// config.js se evalúe (setupFiles corren antes que los test files).
process.env.JWT_SECRET = 'test-secret';
process.env.API_PREFIX = '/api-backend';
process.env.R2_ACCOUNT_ID = 'test-account';
process.env.R2_ACCESS_KEY_ID = 'test-access-key';
process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key';
process.env.R2_BUCKET = 'mi-mural';
process.env.R2_MAX_UPLOAD_MB = '10';
process.env.R2_PRESIGN_EXPIRES = '3600';
process.env.UPLOAD_MAX_FILES_PER_USER = '10';
process.env.UPLOAD_WINDOW_HOURS = '5';
process.env.UPLOAD_PENDING_TTL_MINUTES = '30';
process.env.TOPIC_MAX_FILES_PER_USER = '10';
process.env.WALL_MAX_FILES = '200';
process.env.WALL_MAX_BYTES = '2147483648';
