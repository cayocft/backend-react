import http from 'node:http';
import { app } from './app.js';
import { config, validateR2Config } from './config.js';
import { connectDB } from './db/index.js';
import { initRealtime } from './realtime.js';

// Sin credenciales de R2 el servidor no puede firmar subidas ni
// descargas: fallamos rápido con un mensaje claro.
try {
  validateR2Config();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

// Conecta a MongoDB antes de aceptar peticiones
try {
  await connectDB();
} catch (err) {
  console.error(`No se pudo conectar a MongoDB: ${err.message}`);
  console.error('Revisa MONGODB_URI en .env: usuario, contraseña (URL-encoded)');
  console.error('y que tu IP esté permitida en Atlas → Network Access.');
  process.exit(1);
}

// Un solo servidor HTTP compartido: Express (REST) + WebSocket (/stream)
const server = http.createServer(app);
initRealtime(server);

server.listen(config.port, () => {
  console.log(`API lista en http://localhost:${config.port}${config.apiPrefix}`);
  console.log(`Tiempo real en ws://localhost:${config.port}${config.apiPrefix}/stream`);
});
