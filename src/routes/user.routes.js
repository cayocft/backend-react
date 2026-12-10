import { Router } from 'express';
import {
  followUser,
  getUser,
  listFollowers,
  listFollowing,
  listUsers,
  searchUsers,
  unfollowUser,
} from '../controllers/user.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const userRouter = Router();

// '/search' y '/me/*' deben ir ANTES de '/:id' para que Express no
// los tome como id.
userRouter.get('/search', requireAuth, searchUsers);
userRouter.get('/me/following', requireAuth, listFollowing);
userRouter.get('/me/followers', requireAuth, listFollowers);
userRouter.get('/', listUsers);
userRouter.get('/:id', getUser);
userRouter.post('/:id/follow', requireAuth, followUser);
userRouter.delete('/:id/follow', requireAuth, unfollowUser);
