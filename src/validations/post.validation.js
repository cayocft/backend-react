import { z } from 'zod';

export const createPostSchema = z.object({
  title: z.string().min(3, 'El título debe tener al menos 3 caracteres'),
  content: z.string().min(1, 'El contenido es obligatorio'),
  // Opcional: id del muro (ObjectId) donde publicar. Sin él el
  // post es público y aparece en el feed global.
  wallId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'El wallId debe ser un ObjectId válido')
    .optional(),
});

// En la actualización todos los campos son opcionales,
// pero debe venir al menos uno.
export const updatePostSchema = createPostSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Debes enviar al menos un campo para actualizar',
  });
