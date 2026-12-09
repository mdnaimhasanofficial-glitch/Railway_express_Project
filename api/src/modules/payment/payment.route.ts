import { Router } from 'express';

import { requireRole } from '../../shared/authz';

import {
  initiatePayment,
  getAllPayments,
  getSinglePayment,
  getBookingPayments,
  updatePaymentStatus,
  getPaymentByTransaction,
  getRefunds,
} from './payment.controller.js';

const paymentRouter = Router();

paymentRouter.post('/', initiatePayment);

paymentRouter.get('/', getAllPayments);

paymentRouter.get('/booking/:bookingId', getBookingPayments);

paymentRouter.get('/transaction/:gateway/:transactionId', getPaymentByTransaction);

// Before /:id — otherwise "refunds" matches the id param.
paymentRouter.get('/refunds', requireRole('admin', 'operator'), getRefunds);

paymentRouter.get('/:id', getSinglePayment);

paymentRouter.patch('/:id/status', updatePaymentStatus);

export default paymentRouter;
