import { z } from 'zod';

export const createCommentSchema = z.object({
  content: z
    .string()
    .min(1, 'El comentario no puede estar vacío')
    .max(500, 'El comentario no puede superar los 500 caracteres'),
  // NOTA: el autor se toma del token JWT (req.user), ya no se
  // acepta userId en el body — los comentarios ya no son anónimos.
});
