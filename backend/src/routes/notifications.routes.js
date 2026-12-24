import { Router } from 'express';
import { listMyNotifications, markRead, notificationSchema, sendNotification } from '../controllers/notifications.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.use(authenticate);
router.get('/', listMyNotifications);
router.patch('/:notificationId/read', markRead);
router.post('/', authorizeRoles('admin'), validate(notificationSchema), sendNotification);

export default router;

