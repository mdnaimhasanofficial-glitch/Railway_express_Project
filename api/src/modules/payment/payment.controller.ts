import { Request, Response } from 'express';

import {
  initiatePaymentService,
  getAllPaymentsService,
  getSinglePaymentService,
  getBookingPaymentsService,
  updatePaymentStatusService,
  getPaymentByTransactionService,
  listRefundsService,
} from './payment.service.js';

import { PaymentStatus, PaymentGateway } from './payment.model.js';

// 1. Initiate Payment
export const initiatePayment = async (req: Request, res: Response) => {
  try {
    const payment = await initiatePaymentService(req.body);

    res.status(201).json({
      success: true,
      message: 'Payment initiated successfully!',
      data: payment,
    });
  } catch (error: any) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// 2. Get All Payments
export const getAllPayments = async (req: Request, res: Response) => {
  try {
    const payments = await getAllPaymentsService();

    res.status(200).json({
      success: true,
      message: 'Payments retrieved successfully!',
      data: payments,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// 3. Get Single Payment
export const getSinglePayment = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const payment = await getSinglePaymentService(req.params.id);

    res.status(200).json({
      success: true,
      message: 'Payment retrieved successfully!',
      data: payment,
    });
  } catch (error: any) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// 4. Get Booking Payment History
export const getBookingPayments = async (req: Request<{ bookingId: string }>, res: Response) => {
  try {
    const payments = await getBookingPaymentsService(req.params.bookingId);

    res.status(200).json({
      success: true,
      message: 'Booking payments retrieved successfully!',
      data: payments,
    });
  } catch (error: any) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// 5. Update Payment Status
export const updatePaymentStatus = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { expectedStatus, newStatus, gatewayTransactionId } = req.body;

    const payment = await updatePaymentStatusService(
      req.params.id,
      expectedStatus as PaymentStatus,
      newStatus as PaymentStatus,
      gatewayTransactionId,
    );

    res.status(200).json({
      success: true,
      message: 'Payment status updated successfully!',
      data: payment,
    });
  } catch (error: any) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// 6. Get Payment By Transaction ID
export const getPaymentByTransaction = async (
  req: Request<{ gateway: string; transactionId: string }>,
  res: Response,
) => {
  try {
    const { gateway, transactionId } = req.params;

    const payment = await getPaymentByTransactionService(gateway as PaymentGateway, transactionId);

    res.status(200).json({
      success: true,
      message: 'Payment retrieved successfully!',
      data: payment,
    });
  } catch (error: any) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// 7. List Refunds (dashboard queue — docs/06 §13)
export const getRefunds = async (_req: Request, res: Response) => {
  try {
    const refunds = await listRefundsService();

    res.status(200).json({
      success: true,
      message: 'Refunds retrieved successfully!',
      data: refunds,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : 'Unexpected error',
    });
  }
};
