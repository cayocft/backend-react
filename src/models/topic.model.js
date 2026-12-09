import { Schema, model } from 'mongoose';

// Temas del muro (panel lateral estilo Classroom).
// Solo el owner del muro crea/edita temas. Dos tipos:
//   - "normal": siempre abierto a subidas de los miembros.
//   - "timer":  se cierra cuando closesAt (UTC) queda en el pasado;
//              el owner puede editar closesAt para reabrirlo.
const topicSchema = new Schema(
  {
    wall: { type: Schema.Types.ObjectId, ref: 'Wall', required: true },
    title: { type: String, required: true },
    kind: { type: String, enum: ['normal', 'timer'], default: 'normal' },
    closesAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

topicSchema.index({ wall: 1, createdAt: 1 });

topicSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Topic = model('Topic', topicSchema);
