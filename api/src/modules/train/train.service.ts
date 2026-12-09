import Train, { type ITrain } from './train.model';
import { isValidObjectId, type Types } from 'mongoose';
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

/**
 * Partial update from the edit form (dashboard doc D10): invalid ids read
 * as not-found (404), a `trainNumber` owned by another train is rejected
 * before the unique index would throw, and `runValidators` enforces the
 * schema rules (`min: 0`, required strings) on the changed paths.
 */
export const updateTrainService = async (id: string, payload: ITrain) => {
  if (!isValidObjectId(id)) return null;

  if (typeof payload.trainNumber === 'string') {
    const duplicate = await Train.findOne({
      trainNumber: payload.trainNumber,
      _id: { $ne: id },
    });
    if (duplicate) {
      throw new Error('Train already exists!');
    }
  }

  return Train.findByIdAndUpdate(id, payload, { returnDocument: 'after', runValidators: true });
};

export const deleteTrainService = async (id: string) => {
  if (!isValidObjectId(id)) {
    throw new Error('Train not found!');
  }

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
