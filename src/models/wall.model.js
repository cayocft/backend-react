import { Schema, model } from 'mongoose';

// Modelo de walls (muros de clase): espacios privados de publicación
// agrupados por un código de invitación de 6 caracteres.
// - owner: quien creó el muro (Docente, por ejemplo).
// - members: usuarios que se unieron con el código (incluye al owner).
// - hidden: el owner puede "ocultar" el muro; deja de aparecer en
//   "Mi mural" de los miembros y en el feed agregado.
// - inviteCode: único, se genera al crear el muro.
const wallSchema = new Schema(
  {
    name: { type: String, required: true },
    inviteCode: { type: String, required: true, unique: true, uppercase: true },
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    hidden: { type: Boolean, default: false },
    // Ventana de "gestión de miembros": mientras now < memberEditUntil
    // cada miembro puede renombrar/eliminar SUS propios ítems de tema.
    // La activa solo el owner (15 min) y expira sola.
    memberEditUntil: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

wallSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Wall = model('Wall', wallSchema);
