import cors from 'cors';
import express from 'express';
import { authRouter } from './modules/auth/auth.routes';
import { trainRouter } from './modules/train/train.routes';
import paymentRouter from './modules/payment/payment.route';
import { usersRouter } from './modules/users/users.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { bookingsRouter } from './modules/bookings/bookings.routes';
import { auditRouter } from './modules/audit/audit.routes';

// Assembly only: middleware here, HTTP routes in src/routes and src/modules.
const app = express();

app.use(cors());
// better-auth reads the raw body itself — must precede express.json().
app.use(authRouter);
app.use(express.json());

app.use('/api', trainRouter);
app.use('/api/payment', paymentRouter);
app.use('/api/users', usersRouter);
app.use('/api', dashboardRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/audit', auditRouter);

export default app;
