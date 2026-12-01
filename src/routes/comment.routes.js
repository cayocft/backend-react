import { Router } from 'express';
import { deleteComment, updateComment } from '../controllers/comment.controller.js';
import {
  createCommentReaction,
  listCommentReactions,
} from '../controllers/commentReaction.controller.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { createCommentSchema } from '../validations/comment.validation.js';
import { createReactionSchema } from '../validations/reaction.validation.js';

// El DELETE de comentarios y las reacciones a comentarios viven aquí.
// Las reacciones van anidadas bajo /comments/:commentId/reactions porque
// siempre pertenecen a un comentario (mismo patrón que /posts/:postId).
export const commentRouter = Router();

// Editar usa el mismo schema que crear ({ content } validado).
commentRouter.put('/:id', requireAuth, validate(createCommentSchema), updateComment);
commentRouter.delete('/:id', requireAuth, deleteComment);
commentRouter.get('/:commentId/reactions', optionalAuth, listCommentReactions);
commentRouter.post(
  '/:commentId/reactions',
  requireAuth,
  validate(createReactionSchema),
  createCommentReaction,
);
