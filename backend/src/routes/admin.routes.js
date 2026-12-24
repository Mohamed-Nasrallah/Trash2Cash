import { Router } from 'express';
import { getSettings, listAdminBags, listAdminBookings, monthlyReport, overview, settingsSchema, updateSettings } from '../controllers/admin.controller.js';
import { updateBooking, adminBookingSchema } from '../controllers/bookings.controller.js';
import { sendNotification, notificationSchema } from '../controllers/notifications.controller.js';
import {
  createOffer,
  createPartner,
  deleteOffer,
  listAdminOffers,
  listAdminPartners,
  listAdminRedemptions,
  offerSchema,
  partnerSchema,
  redemptionStatusSchema,
  updateOffer,
  updatePartner,
  updateRedemptionStatus
} from '../controllers/partners.controller.js';
import { adminUserSchema, listUsers, updateUserByAdmin } from '../controllers/users.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.use(authenticate, authorizeRoles('admin'));
router.get('/overview', overview);
router.get('/reports/monthly', monthlyReport);
router.get('/settings', getSettings);
router.put('/settings', validate(settingsSchema), updateSettings);
router.get('/users', listUsers);
router.put('/users/:userId', validate(adminUserSchema), updateUserByAdmin);
router.get('/bookings', listAdminBookings);
router.put('/bookings/:bookingId', validate(adminBookingSchema), updateBooking);
router.get('/bags', listAdminBags);
router.get('/partners', listAdminPartners);
router.post('/partners', validate(partnerSchema), createPartner);
router.put('/partners/:partnerId', validate(partnerSchema), updatePartner);
router.get('/partner-offers', listAdminOffers);
router.post('/partner-offers', validate(offerSchema), createOffer);
router.put('/partner-offers/:offerId', validate(offerSchema), updateOffer);
router.delete('/partner-offers/:offerId', deleteOffer);
router.get('/redemptions', listAdminRedemptions);
router.put('/redemptions/:redemptionId', validate(redemptionStatusSchema), updateRedemptionStatus);
router.post('/notifications', validate(notificationSchema), sendNotification);

export default router;
