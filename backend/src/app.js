import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';

import adminRoutes from './routes/admin.routes.js';
import authRoutes from './routes/auth.routes.js';
import bagRoutes from './routes/bags.routes.js';
import bookingRoutes from './routes/bookings.routes.js';
import categoryRoutes from './routes/categories.routes.js';
import notificationRoutes from './routes/notifications.routes.js';
import partnerRoutes from './routes/partners.routes.js';
import paymentRoutes from './routes/payments.routes.js';
import planRoutes from './routes/plans.routes.js';
import truckRoutes from './routes/trucks.routes.js';
import userRoutes from './routes/users.routes.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

const app = express();
const allowedOrigins = new Set([
  process.env.CLIENT_URL || 'http://localhost:5173',
  'http://localhost:5173',
  'http://localhost:5174'
]);

app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error(`CORS blocked origin: ${origin}`));
  },
  credentials: true
}));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Trash2Cash API' });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/plans', planRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/bags', bagRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/trucks', truckRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/partners', partnerRoutes);
app.use('/api/admin', adminRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
