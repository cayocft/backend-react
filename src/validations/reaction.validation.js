import { z } from 'zod';

// Tipos de reacción que acepta la API. Cualquier otro valor
// es rechazado con un 400 explicando las opciones válidas.
export const REACTION_TYPES = ['like', 'love', 'haha', 'wow', 'sad', 'angry'];

export const createReactionSchema = z.object({
  type: z.enum(REACTION_TYPES, `El tipo debe ser uno de: ${REACTION_TYPES.join(', ')}`),
  // NOTA: el usuario que reacciona se toma del token JWT
  // (req.user), ya no se acepta userId en el body.
});
