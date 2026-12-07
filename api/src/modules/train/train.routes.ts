import { Router } from 'express';
import {
  createTrain,
  deleteTrain,
  getAllTrains,
  getSingleTrain,
  updateTrain,
} from './train.controller';

export const trainRouter = Router();

trainRouter.post('/trains', createTrain);
trainRouter.get('/trains', getAllTrains);
trainRouter.get('/trains/:id', getSingleTrain);
trainRouter.patch('/trains/:id', updateTrain);
trainRouter.delete('trains/:id', deleteTrain);
