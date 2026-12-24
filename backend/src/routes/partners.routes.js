import { validate } from '../middleware/validate.js';
import { Router } from 'express';
import { listMyRedemptions, listPartners, redeemOffer, redeemSchema } from '../controllers/partners.controller.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

router.use(authenticate);
router.get('/', listPartners);
router.get('/redemptions', listMyRedemptions);
router.post('/offers/:offerId/redeem', validate(redeemSchema), redeemOffer);

export default router;
