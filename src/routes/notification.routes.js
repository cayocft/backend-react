import { Router } from 'express';
import {
  listNotifications,
  markAllRead,
  markRead,
  unreadCount,
} from '../controllers/notification.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const notificationRouter = Router();

// '/unread-count' y '/read-all' deben ir antes que '/:id/read'.
notificationRouter.get('/', requireAuth, listNotifications);
notificationRouter.get('/unread-count', requireAuth, unreadCount);
notificationRouter.put('/read-all', requireAuth, markAllRead);
notificationRouter.put('/:id/read', requireAuth, markRead);
