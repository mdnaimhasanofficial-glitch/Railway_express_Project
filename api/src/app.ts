import cors from 'cors';
import express from 'express';
import { authRouter } from './modules/auth/auth.routes';
import { trainRouter } from './modules/train/train.routes';
import paymentRouter from './modules/payment/payment.route';

// Assembly only: middleware here, HTTP routes in src/routes and src/modules.
const app = express();

app.use(cors());
// better-auth reads the raw body itself — must precede express.json().
app.use(authRouter);
app.use(express.json());

app.use('/api', trainRouter);
app.use('/api/payment', paymentRouter);

export default app;
