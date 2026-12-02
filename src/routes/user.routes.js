import { Router } from 'express';
import {
  followUser,
  getUser,
  listFollowing,
  listUsers,
  searchUsers,
  unfollowUser,
} from '../controllers/user.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const userRouter = Router();

// '/search' debe ir ANTES de '/:id' para que Express no lo tome como id.
userRouter.get('/search', requireAuth, searchUsers);
userRouter.get('/me/following', requireAuth, listFollowing);
userRouter.get('/', listUsers);
userRouter.get('/:id', getUser);
userRouter.post('/:id/follow', requireAuth, followUser);
userRouter.delete('/:id/follow', requireAuth, unfollowUser);
