// Maneja rutas que no existen (se monta al final de app.js)
export function notFound(req, res) {
  res.status(404).json({ error: `Ruta no encontrada: ${req.method} ${req.originalUrl}` });
}

// Manejador central de errores. Express 5 envía aquí automáticamente
// cualquier error lanzado (o promesa rechazada) en los controladores.
export function errorHandler(err, req, res, _next) {
  // Log seguro: NUNCA err.config / err.request / err.$response —
  // los errores del SDK S3 arrastran el header Authorization.
  // Solo nombre, mensaje y status HTTP de R2.
  console.error('[error]', {
    route: `${req.method} ${req.originalUrl}`,
    name: err.name,
    message: err.message,
    s3Status: err.$metadata?.httpStatusCode,
  });

  // Error de MongoDB/Mongoose al violar un índice único (email, rut)
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue ?? {})[0] ?? 'dato único';
    return res.status(409).json({ error: `Ya existe un registro con ese ${field}` });
  }

  // Error de Mongoose al castear un ObjectId con formato inválido
  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'ID o formato de dato inválido' });
  }

  // Errores del SDK de R2/S3. Nunca filtramos credenciales ni
  // detalles internos al cliente: solo un status y mensaje genérico.
  if (err.$metadata) {
    const status = err.$metadata.httpStatusCode;
    if (status === 404 || err.name === 'NoSuchKey' || err.name === 'NotFound') {
      return res.status(404).json({ error: 'Archivo no encontrado en el almacenamiento' });
    }
    if (err.name === 'AccessDenied' || status === 403) {
      return res.status(500).json({ error: 'Error de almacenamiento' });
    }
    return res.status(502).json({ error: 'Error al comunicarse con el almacenamiento' });
  }

  res.status(500).json({ error: 'Error interno del servidor' });
}
