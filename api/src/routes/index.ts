import { Router } from 'express';
import {
  createTrain,
  deleteTrain,
  getAllTrains,
  getSingleTrain,
  updateTrain,
} from '../modules/train/train.controller';

const router = Router();

router.post('/', createTrain);
router.get('/', getAllTrains);
router.get('/:id', getSingleTrain);
router.patch('/:id', updateTrain);
router.delete('/:id', deleteTrain);

export default router;
