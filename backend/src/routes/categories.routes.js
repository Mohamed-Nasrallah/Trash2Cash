import { Router } from 'express';
import { categorySchema, createCategory, deleteCategory, listCategories, updateCategory } from '../controllers/categories.controller.js';
import { authenticate, authorizeRoles, optionalAuthenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.get('/', optionalAuthenticate, listCategories);
router.post('/', authenticate, authorizeRoles('admin'), validate(categorySchema), createCategory);
router.put('/:categoryId', authenticate, authorizeRoles('admin'), validate(categorySchema), updateCategory);
router.delete('/:categoryId', authenticate, authorizeRoles('admin'), deleteCategory);

export default router;
