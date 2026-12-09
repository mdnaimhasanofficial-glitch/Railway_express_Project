import type { Request, Response } from 'express';
import { listBookings } from './bookings.service';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

export async function getBookings(_req: Request, res: Response): Promise<void> {
  try {
    const bookings = await listBookings();
    res.status(200).json({
      success: true,
      message: 'Bookings retrieved successfully!',
      data: bookings,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: errorMessage(error) });
  }
}
