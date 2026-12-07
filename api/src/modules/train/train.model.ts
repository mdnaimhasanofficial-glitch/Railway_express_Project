import mongoose, { type Document, Schema } from 'mongoose';

export interface ITrain extends Document {
  trainName: string;
  trainNumber: string;
  source: string;
  destination: string;
  departureTime: string;
  arrivalTime: string;
  ticketPrice: number;
  availableSeats: number;
  isActive: boolean;
}

const TrainSchema = new Schema<ITrain>(
  {
    trainName: {
      type: String,
      required: true,
      trim: true,
    },
    trainNumber: {
      type: String,
      required: true,
      unique: true,
    },
    source: {
      type: String,
      required: true,
    },
    destination: {
      type: String,
      required: true,
    },
    departureTime: {
      type: String,
      required: true,
    },
    arrivalTime: {
      type: String,
      required: true,
    },
    ticketPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    availableSeats: {
      type: Number,
      required: true,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

const Train = mongoose.model<ITrain>('Train', TrainSchema);

export default Train;
