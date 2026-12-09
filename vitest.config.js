import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./tests/setup.js'],
    // mongodb-memory-server descarga el binario de mongod la primera
    // vez; timeouts amplios para no falsear por la descarga inicial.
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Una sola instancia de Mongo en memoria por archivo es suficiente;
    // evitamos paralelismo para no levantar varios mongod a la vez.
    fileParallelism: false,
  },
});
