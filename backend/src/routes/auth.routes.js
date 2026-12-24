import { Router } from 'express';
import { login, loginSchema, me, register, registerSchema } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.post('/register', validate(registerSchema), register);
router.post('/login', validate(loginSchema), login);
router.post('/logout', (_req, res) => res.status(204).send());
router.get('/me', authenticate, me);

export default router;

