import mongoose, { Schema, type InferSchemaType } from 'mongoose';

// Payment Status
export enum PaymentStatus {
  INITIATED = 'INITIATED',
  PENDING = 'PENDING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  UNKNOWN = 'UNKNOWN',
  REFUNDED = 'REFUNDED',
}

// Payment Gateway
export enum PaymentGateway {
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  SSL_COMMERZ = 'SSL_COMMERZ',
  OTHER = 'OTHER',
}

const PaymentSchema = new Schema(
  {
    bookingId: {
      type: Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      index: true,
    },

    // Unique request key for idempotency
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
    },

    // Payment Gateway
    gateway: {
      type: String,
      enum: Object.values(PaymentGateway),
      required: true,
    },

    // Gateway transaction reference
    gatewayTransactionId: {
      type: String,
      trim: true,
      default: null,
    },

    // Amount in smallest currency unit (paisa)
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'Amount must be a safe integer',
      },
    },

    currency: {
      type: String,
      default: 'BDT',
      uppercase: true,
      required: true,
    },

    status: {
      type: String,
      enum: Object.values(PaymentStatus),
      default: PaymentStatus.INITIATED,
      required: true,
    },

    // Gateway response information (sanitized)
    gatewayResponse: {
      type: Schema.Types.Mixed,
      default: null,
    },

    failureReason: {
      type: String,
      default: null,
    },

    paidAt: {
      type: Date,
      default: null,
    },

    verifiedAt: {
      type: Date,
      default: null,
    },

    version: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Unique idempotency key
PaymentSchema.index({ idempotencyKey: 1 }, { unique: true });

// Prevent duplicate gateway transactions
PaymentSchema.index(
  { gateway: 1, gatewayTransactionId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      gatewayTransactionId: { $type: 'string' },
    },
  },
);

// Booking payment history
PaymentSchema.index({
  bookingId: 1,
  createdAt: -1,
});

export type PaymentType = InferSchemaType<typeof PaymentSchema>;

const Payment: mongoose.Model<PaymentType> =
  mongoose.models.Payment ?? mongoose.model<PaymentType>('Payment', PaymentSchema);

export default Payment;
