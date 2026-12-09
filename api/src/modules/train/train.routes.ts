import { Router } from 'express';
import { requireRole } from '../../shared/authz';
import {
  createTrain,
  deleteTrain,
  getAllTrains,
  getSingleTrain,
  getSchedules,
  updateTrain,
} from './train.controller';

export const trainRouter = Router();

trainRouter.post('/trains', requireRole('admin'), createTrain);
trainRouter.get('/trains', getAllTrains);
trainRouter.get('/schedules', requireRole('admin', 'operator'), getSchedules);
trainRouter.get('/trains/:id', getSingleTrain);
trainRouter.patch('/trains/:id', updateTrain);
trainRouter.delete('trains/:id', deleteTrain);
