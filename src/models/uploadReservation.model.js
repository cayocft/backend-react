import { Schema, model } from 'mongoose';

// Reserva de subida: cada URL prefirmada emitida deja un registro.
// Sin esto, un cliente podría pedir presign en bucle y llenar el
// bucket sin jamás confirmar (objetos huérfanos sin costo para él).
//
// - pending:   presign emitido, aún no llega el confirm.
//              expiresAt alimenta el índice TTL de Mongo: si el
//              cliente nunca confirma, la reserva desaparece sola.
// - confirmed: el confirm validó el objeto real en R2 y creó el
//              TopicItem. expiresAt queda null → sin expiración.
const uploadReservationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    wall: { type: Schema.Types.ObjectId, ref: 'Wall', required: true },
    topic: { type: Schema.Types.ObjectId, ref: 'Topic', required: true },
    key: { type: String, required: true, unique: true },
    size: { type: Number, default: null },
    status: { type: String, enum: ['pending', 'confirmed'], default: 'pending' },
    expiresAt: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// TTL: borra reservas pending vencidas (el cliente nunca confirmó).
uploadReservationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
uploadReservationSchema.index({ user: 1, wall: 1, createdAt: -1 });
uploadReservationSchema.index({ wall: 1, status: 1 });
uploadReservationSchema.index({ topic: 1, user: 1, status: 1 });

export const UploadReservation = model('UploadReservation', uploadReservationSchema);
