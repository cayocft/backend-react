import { Router } from 'express';
import { deleteCommentReaction } from '../controllers/commentReaction.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

// Solo el DELETE vive aquí. Los GET/POST de reacciones a comentarios
// van anidados bajo /comments/:commentId/reactions (ver comment.routes.js).
// Requiere token y solo el autor de la reacción puede eliminarla.
export const commentReactionRouter = Router();

commentReactionRouter.delete('/:id', requireAuth, deleteCommentReaction);
