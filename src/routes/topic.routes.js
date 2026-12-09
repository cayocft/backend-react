import { Router } from 'express';
import {
  createTopic,
  deleteTopic,
  listTopics,
  updateTopic,
} from '../controllers/topic.controller.js';
import {
  confirmUpload,
  createLink,
  deleteItem,
  getItemUrl,
  getUploadQuota,
  listItems,
  presignUpload,
  renameItem,
} from '../controllers/topicItem.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  confirmSchema,
  createLinkSchema,
  createTopicSchema,
  presignSchema,
  renameItemSchema,
  updateTopicSchema,
} from '../validations/topic.validation.js';

// Temas e ítems del muro, montado en /walls/:wallId/topics.
// mergeParams para leer :wallId definido en el router padre.
// Todos los endpoints exigen token; la membresía/permisos se
// verifican en los controladores via loadWallTopic.
export const topicRouter = Router({ mergeParams: true });

topicRouter.post('/', requireAuth, validate(createTopicSchema), createTopic);
topicRouter.get('/', requireAuth, listTopics);
topicRouter.patch('/:topicId', requireAuth, validate(updateTopicSchema), updateTopic);
topicRouter.delete('/:topicId', requireAuth, deleteTopic);

topicRouter.post('/:topicId/items/links', requireAuth, validate(createLinkSchema), createLink);
topicRouter.post('/:topicId/items/presign', requireAuth, validate(presignSchema), presignUpload);
topicRouter.post('/:topicId/items/confirm', requireAuth, validate(confirmSchema), confirmUpload);
topicRouter.get('/:topicId/items/quota', requireAuth, getUploadQuota);
topicRouter.get('/:topicId/items', requireAuth, listItems);
topicRouter.patch('/:topicId/items/:itemId', requireAuth, validate(renameItemSchema), renameItem);
topicRouter.delete('/:topicId/items/:itemId', requireAuth, deleteItem);
topicRouter.get('/:topicId/items/:itemId/url', requireAuth, getItemUrl);
