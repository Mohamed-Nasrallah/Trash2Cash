import { Router } from 'express';
import { bagSchema, createBag, getBag, listMyBags, quoteBag } from '../controllers/bags.controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.use(authenticate);
router.get('/', listMyBags);
router.get('/:bagId', getBag);
router.post('/quote', validate(bagSchema), quoteBag);
router.post('/', validate(bagSchema), createBag);

export default router;

