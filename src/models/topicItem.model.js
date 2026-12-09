import { Schema, model } from 'mongoose';

// Ítems de un tema: archivos (subidos a R2) o enlaces (solo URL).
// - name: nombre visible; renombrar solo toca la BD, el objeto
//   en R2 mantiene su key inmutable (fileKey).
// - wall: desnormalizado desde topic.wall para chequeos de
//   membresía sin doble lookup.
const topicItemSchema = new Schema(
  {
    topic: { type: Schema.Types.ObjectId, ref: 'Topic', required: true },
    wall: { type: Schema.Types.ObjectId, ref: 'Wall', required: true },
    type: { type: String, enum: ['file', 'link'], required: true },
    name: { type: String, required: true },
    // Solo type "file":
    fileKey: { type: String, default: null },
    fileSize: { type: Number, default: null },
    mimeType: { type: String, default: null },
    // Solo type "link":
    url: { type: String, default: null },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

topicItemSchema.index({ topic: 1, createdAt: -1 });
topicItemSchema.index({ wall: 1 });

topicItemSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const TopicItem = model('TopicItem', topicItemSchema);
