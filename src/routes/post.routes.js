import { Router } from 'express';
import { createComment, listComments } from '../controllers/comment.controller.js';
import {
  createPost,
  deletePost,
  getPost,
  listMyPosts,
  listPosts,
  updatePost,
} from '../controllers/post.controller.js';
import { createReaction, listReactions } from '../controllers/reaction.controller.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { createCommentSchema } from '../validations/comment.validation.js';
import { createPostSchema, updatePostSchema } from '../validations/post.validation.js';
import { createReactionSchema } from '../validations/reaction.validation.js';

export const postRouter = Router();

// Lectura pública (optionalAuth: el token solo se usa para posts de muro),
// escritura protegida
postRouter.get('/', listPosts);
// '/mine' debe ir ANTES de '/:id' para que Express no lo tome como id.
postRouter.get('/mine', requireAuth, listMyPosts);
postRouter.get('/:id', optionalAuth, getPost);
postRouter.post('/', requireAuth, validate(createPostSchema), createPost);
postRouter.put('/:id', requireAuth, validate(updatePostSchema), updatePost);
postRouter.delete('/:id', requireAuth, deletePost);

// Reacciones y comentarios: la LECTURA es pública (posts de muro
// exigen membresía vía optionalAuth) y la ESCRITURA requiere token:
// el autor/usuario se toma del JWT, ya no hay anónimos.
postRouter.get('/:postId/reactions', optionalAuth, listReactions);
postRouter.post('/:postId/reactions', requireAuth, validate(createReactionSchema), createReaction);
postRouter.get('/:postId/comments', optionalAuth, listComments);
postRouter.post('/:postId/comments', requireAuth, validate(createCommentSchema), createComment);
