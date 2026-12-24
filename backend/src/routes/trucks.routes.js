import { Router } from 'express';
import { createServiceArea, createTruck, deleteTruck, listTrucks, serviceAreaSchema, truckSchema, updateServiceArea, updateTruck } from '../controllers/trucks.controller.js';
import { listServiceAreas } from '../controllers/bookings.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.use(authenticate, authorizeRoles('admin'));
router.get('/', listTrucks);
router.post('/', validate(truckSchema), createTruck);
router.put('/:truckId', validate(truckSchema), updateTruck);
router.delete('/:truckId', deleteTruck);
router.get('/areas/all', listServiceAreas);
router.post('/areas', validate(serviceAreaSchema), createServiceArea);
router.put('/areas/:areaId', validate(serviceAreaSchema), updateServiceArea);

export default router;

