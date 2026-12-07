import Train, { type ITrain } from './train.model';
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
