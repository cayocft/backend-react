import { Schema, model } from 'mongoose';
import { config } from '../config.js';

// Contador atómico de presigns por usuario+muro+ventana de tiempo.
// Se incrementa con findOneAndUpdate/$inc ANTES de firmar la URL:
// así dos requests concurrentes no pueden pasar ambas el límite.
// Si una validación posterior falla, el controlador decrementa.
//
// El índice TTL sobre windowStart (2× la ventana) evita acumular
// documentos: pasado ese tiempo ya no sirven para nada.
const uploadQuotaSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    wall: { type: Schema.Types.ObjectId, ref: 'Wall', required: true },
    windowStart: { type: Date, required: true },
    count: { type: Number, default: 0 },
  },
  {
    timestamps: false,
  },
);

uploadQuotaSchema.index(
  { user: 1, wall: 1, windowStart: 1 },
  { unique: true },
);
uploadQuotaSchema.index(
  { windowStart: 1 },
  { expireAfterSeconds: config.upload.windowHours * 2 * 3600 },
);

export const UploadQuota = model('UploadQuota', uploadQuotaSchema);
