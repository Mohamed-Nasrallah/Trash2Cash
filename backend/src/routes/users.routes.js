import { Router } from 'express';
import { dashboard, donateTree, leaderboard, profileDetails, profileSchema, rewards, updateProfile } from '../controllers/users.controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.use(authenticate);
router.get('/dashboard', dashboard);
router.get('/leaderboard', leaderboard);
router.get('/profile', profileDetails);
router.get('/rewards', rewards);
router.post('/rewards/cash-redemption', (_req, res) => res.status(503).json({ message: 'Cash conversion is currently unavailable.' }));
router.post('/rewards/tree-donation', donateTree);
router.put('/profile', validate(profileSchema), updateProfile);

export default router;
