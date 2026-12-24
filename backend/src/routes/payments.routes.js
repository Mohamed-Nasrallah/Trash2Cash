import { Router } from 'express';
import { checkout, checkoutSchema } from '../controllers/payments.controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.use(authenticate);
router.post('/checkout', validate(checkoutSchema), checkout);

export default router;
