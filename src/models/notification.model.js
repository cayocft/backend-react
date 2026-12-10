import { Schema, model } from 'mongoose';

// Tipos de notificación soportados.
export const NOTIFICATION_TYPES = [
  'comment:on-post', // alguien comentó mi publicación
  'reaction:on-post', // alguien reaccionó a mi publicación
  'reaction:on-comment', // alguien reaccionó a mi comentario
  'follow', // alguien me siguió
];

// Modelo de notifications: una notificación personal dirigida a UN
// usuario (recipient) por la acción de otro (actor).
const notificationSchema = new Schema(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    // Tipo de reacción (like, love...) cuando type es reaction:*.
    reaction: { type: String, default: null },
    post: { type: Schema.Types.ObjectId, ref: 'Post', default: null },
    comment: { type: Schema.Types.ObjectId, ref: 'Comment', default: null },
    read: { type: Boolean, default: false },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

notificationSchema.index({ recipient: 1, createdAt: -1 });

notificationSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Notification = model('Notification', notificationSchema);
