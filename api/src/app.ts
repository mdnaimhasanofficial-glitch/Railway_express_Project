import cors from 'cors';
import express from 'express';
import { trainRouter } from './modules/train/train.routes';
import paymentRouter from './modules/payment/payment.route';

// Assembly only: middleware here, HTTP routes in src/routes and src/modules.
const app = express();

app.use(cors());
app.use(express.json());

app.use('/api', trainRouter);
app.use('/api/payment', paymentRouter);

export default app;
