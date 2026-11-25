import { Router } from 'express';
import { deleteReaction } from '../controllers/reaction.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

// Solo el DELETE vive aquí. Los GET/POST de reacciones van anidados
// bajo /posts/:postId/reactions (ver post.routes.js) porque una
// reacción siempre pertenece a un post.
// Requiere token y solo el autor de la reacción puede eliminarla.
export const reactionRouter = Router();

reactionRouter.delete('/:id', requireAuth, deleteReaction);
