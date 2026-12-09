import { Router } from 'express';
import { activateManageWindow } from '../controllers/topic.controller.js';
import {
  createWall,
  getWall,
  hideWall,
  joinWall,
  leaveWall,
  listMyWalls,
  listWallPosts,
  removeMember,
  unhideWall,
  wallFeed,
} from '../controllers/wall.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { createWallSchema, joinWallSchema } from '../validations/wall.validation.js';

// Muros de clase: todos los endpoints requieren token.
// OJO: '/mine' y '/feed' deben ir ANTES de '/:id' para que
// Express no los tome como un id.
export const wallRouter = Router();

wallRouter.post('/', requireAuth, validate(createWallSchema), createWall);
wallRouter.get('/mine', requireAuth, listMyWalls);
wallRouter.get('/feed', requireAuth, wallFeed);
wallRouter.post('/join', requireAuth, validate(joinWallSchema), joinWall);
wallRouter.post('/:id/leave', requireAuth, leaveWall);
wallRouter.delete('/:id/members/:userId', requireAuth, removeMember);
wallRouter.get('/:id', requireAuth, getWall);
wallRouter.get('/:id/posts', requireAuth, listWallPosts);
wallRouter.post('/:id/hide', requireAuth, hideWall);
wallRouter.post('/:id/unhide', requireAuth, unhideWall);
wallRouter.post('/:id/manage', requireAuth, activateManageWindow);
