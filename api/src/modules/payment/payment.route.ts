import { Router } from 'express';

import {
  initiatePayment,
  getAllPayments,
  getSinglePayment,
  getBookingPayments,
  updatePaymentStatus,
  getPaymentByTransaction,
} from './payment.controller.js';

const paymentRouter = Router();

paymentRouter.post('/', initiatePayment);

paymentRouter.get('/', getAllPayments);

paymentRouter.get('/booking/:bookingId', getBookingPayments);

paymentRouter.get('/transaction/:gateway/:transactionId', getPaymentByTransaction);

paymentRouter.get('/:id', getSinglePayment);

paymentRouter.patch('/:id/status', updatePaymentStatus);

export default paymentRouter;
