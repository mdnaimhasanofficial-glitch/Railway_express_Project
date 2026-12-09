import Train, { type ITrain } from './train.model';
import type { Types } from 'mongoose';
import { getDatabase } from '../../shared/db/database';
//Create Train
export const createTrainService = async (payload: ITrain) => {
  const existingTrain = await Train.findOne({
    trainNumber: payload.trainNumber,
  });

  if (existingTrain) {
    throw new Error('Train already exists!');
  }
  const train = await Train.create(payload);
  return train;
};

//all train
export const getAllTrainsService = async () => {
  const train = await Train.find();
  return train;
};

// Get Single Train
export const getSingleTrainService = async (id: string) => {
  const train = await Train.findById(id);

  if (!train) {
    throw new Error('Train not found!');
  }

  return train;
};

export const updateTrainService = async (id: string, payload: ITrain) => {
  const train = await Train.findByIdAndUpdate(id, payload, { new: true, runValidators: true });
  if (!train) {
    throw new Error('Train not found!');
  }
};

export const deleteTrainService = async (id: string) => {
  const train = await Train.findByIdAndDelete(id);

  if (!train) {
    throw new Error('Train not found!');
  }
  return train;
};

type JourneyDoc = {
  _id: Types.ObjectId;
  trainNumber: unknown;
  serviceDate: unknown;
  status: unknown;
  soldSeats: unknown;
};

/**
 * Schedule list for the dashboard (docs/06 §13 `/admin/schedules`): a
 * published schedule IS a journey (doc 05 §3.4). The schedule feature does
 * not exist yet, so the collection is simply empty — no fabricated rows.
 */
export const getSchedulesService = async (): Promise<Record<string, unknown>[]> => {
  const docs = await getDatabase()
    .collection<JourneyDoc>('journeys')
    .find({}, { projection: { _id: 1, trainNumber: 1, serviceDate: 1, status: 1, soldSeats: 1 } })
    .sort({ serviceDate: -1 })
    .limit(100)
    .toArray();

  return docs.map((doc) => ({
    id: String(doc._id),
    trainNumber: doc.trainNumber,
    serviceDate: doc.serviceDate,
    status: doc.status,
    soldSeats: doc.soldSeats,
  }));
};
