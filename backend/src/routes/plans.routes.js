import { Router } from 'express';
import { createPlan, deletePlan, getPlan, listPlans, planSchema, updatePlan } from '../controllers/plans.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.get('/', listPlans);
router.get('/:planId', getPlan);
router.post('/', authenticate, authorizeRoles('admin'), validate(planSchema), createPlan);
router.put('/:planId', authenticate, authorizeRoles('admin'), validate(planSchema), updatePlan);
router.delete('/:planId', authenticate, authorizeRoles('admin'), deletePlan);

export default router;
