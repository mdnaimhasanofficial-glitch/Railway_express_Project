import mongoose from 'mongoose';
import { getDatabase } from '../../shared/db/database';
import Payment, { PaymentStatus, type PaymentGateway } from './payment.model.js';

// 1. Initiate Payment
export const initiatePaymentService = async (payload: {
  bookingId: string;
  idempotencyKey: string;
  gateway: PaymentGateway;
  amountMinor: number;
  currency?: string;
}) => {
  // Check existing payment request
  const existingPayment = await Payment.findOne({
    idempotencyKey: payload.idempotencyKey,
  });

  if (existingPayment) {
    return existingPayment;
  }

  const payment = await Payment.create({
    ...payload,
    status: PaymentStatus.INITIATED,
  });

  return payment;
};

// 2. Get All Payments
export const getAllPaymentsService = async () => {
  return await Payment.find().sort({ createdAt: -1 });
};

// 3. Get Single Payment
export const getSinglePaymentService = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error('Invalid payment ID');
  }

  const payment = await Payment.findById(id);

  if (!payment) {
    throw new Error('Payment not found');
  }

  return payment;
};

// 4. Get Booking Payment History
export const getBookingPaymentsService = async (bookingId: string) => {
  if (!mongoose.isValidObjectId(bookingId)) {
    throw new Error('Invalid booking ID');
  }

  return await Payment.find({ bookingId }).sort({ createdAt: -1 });
};

// 5. Update Payment Status
export const updatePaymentStatusService = async (
  paymentId: string,
  expectedStatus: PaymentStatus,
  newStatus: PaymentStatus,
  gatewayTransactionId?: string,
) => {
  if (!mongoose.isValidObjectId(paymentId)) {
    throw new Error('Invalid payment ID');
  }

  const allowedTransitions: Record<string, string[]> = {
    [PaymentStatus.INITIATED]: [PaymentStatus.PENDING, PaymentStatus.FAILED, PaymentStatus.UNKNOWN],
    [PaymentStatus.PENDING]: [PaymentStatus.SUCCEEDED, PaymentStatus.FAILED, PaymentStatus.UNKNOWN],
    [PaymentStatus.UNKNOWN]: [PaymentStatus.SUCCEEDED, PaymentStatus.FAILED],
    [PaymentStatus.SUCCEEDED]: [PaymentStatus.REFUNDED],
  };

  if (!allowedTransitions[expectedStatus]?.includes(newStatus)) {
    throw new Error('Invalid payment status transition');
  }

  const now = new Date();

  const updateData: Record<string, any> = {
    status: newStatus,
    verifiedAt: now,
  };

  if (gatewayTransactionId) {
    updateData.gatewayTransactionId = gatewayTransactionId;
  }

  if (newStatus === PaymentStatus.SUCCEEDED) {
    updateData.paidAt = now;
  }

  const payment = await Payment.findOneAndUpdate(
    {
      _id: paymentId,
      status: expectedStatus,
    },
    {
      $set: updateData,
      $inc: { version: 1 },
    },
    {
      new: true,
      runValidators: true,
    },
  );

  if (!payment) {
    throw new Error('Payment status changed or payment not found');
  }

  return payment;
};

// 6. Get Payment By Gateway Transaction ID
export const getPaymentByTransactionService = async (
  gateway: PaymentGateway,
  transactionId: string,
) => {
  const payment = await Payment.findOne({
    gateway,
    gatewayTransactionId: transactionId,
  });

  if (!payment) {
    throw new Error('Payment not found');
  }

  return payment;
};

type RefundDoc = {
  _id: mongoose.Types.ObjectId;
  paymentId: unknown;
  bookingId: unknown;
  amountMinor: unknown;
  status: unknown;
  reason: unknown;
  actor: unknown;
  attemptCount: unknown;
  nextRetryAt: unknown;
  createdAt: unknown;
};

/**
 * 7. List Refunds (dashboard queue — docs/06 §13 `/admin/refunds`).
 * Read-only over doc 05 §3.8; the refund feature does not exist yet, so
 * the collection is simply empty — no fabricated rows.
 */
export const listRefundsService = async (): Promise<Record<string, unknown>[]> => {
  const docs = await getDatabase()
    .collection<RefundDoc>('refunds')
    .find(
      {},
      {
        projection: {
          _id: 1,
          paymentId: 1,
          bookingId: 1,
          amountMinor: 1,
          status: 1,
          reason: 1,
          actor: 1,
          attemptCount: 1,
          nextRetryAt: 1,
          createdAt: 1,
        },
      },
    )
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray();

  return docs.map((doc) => ({
    id: String(doc._id),
    paymentId: doc.paymentId,
    bookingId: doc.bookingId,
    amountMinor: doc.amountMinor,
    status: doc.status,
    reason: doc.reason,
    actor: doc.actor,
    attemptCount: doc.attemptCount,
    nextRetryAt: doc.nextRetryAt,
    createdAt: doc.createdAt,
  }));
};
