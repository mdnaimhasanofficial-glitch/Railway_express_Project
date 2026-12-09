import type { Request, Response } from 'express';
import {
  createTrainService,
  deleteTrainService,
  getAllTrainsService,
  getSingleTrainService,
  getSchedulesService,
  updateTrainService,
} from './train.service';

// Get All Trains
export const getAllTrains = async (req: Request, res: Response) => {
  try {
    const trains = await getAllTrainsService();

    res.status(200).json({
      success: true,
      message: 'Trains retrieved successfully!',
      data: trains,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Create Train
export const createTrain = async (req: Request, res: Response) => {
  try {
    const train = await createTrainService(req.body);

    res.status(201).json({
      success: true,
      message: 'Train created successfully!',
      data: train,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// Get Single Train
export const getSingleTrain = async (req: Request, res: Response) => {
  try {
    const train = await getSingleTrainService(req.params.id);

    res.status(200).json({
      success: true,
      message: 'Train retrieved successfully!',
      data: train,
    });
  } catch (error) {
    res.status(404).json({
      success: false,
      message: error.message,
    });
  }
};

// Update Train
export const updateTrain = async (req: Request, res: Response) => {
  try {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const train = await updateTrainService(id, req.body);

    if (!train) {
      res.status(404).json({ success: false, message: 'Train not found!' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Train updated successfully!',
      data: train,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : 'Unexpected error',
    });
  }
};

// Delete Train
export const deleteTrain = async (req: Request, res: Response) => {
  try {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const train = await deleteTrainService(id);

    res.status(200).json({
      success: true,
      message: 'Train deleted successfully!',
      data: train,
    });
  } catch (error) {
    res.status(404).json({
      success: false,
      message: error instanceof Error ? error.message : 'Unexpected error',
    });
  }
};

// Get Schedules (dashboard oversight — docs/06 §13)
export const getSchedules = async (_req: Request, res: Response) => {
  try {
    const schedules = await getSchedulesService();

    res.status(200).json({
      success: true,
      message: 'Schedules retrieved successfully!',
      data: schedules,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : 'Unexpected error',
    });
  }
};
