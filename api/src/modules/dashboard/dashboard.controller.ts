import type { Request, Response } from 'express';
import { getOverviewCounts } from './dashboard.service';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

export async function getOverview(_req: Request, res: Response): Promise<void> {
  try {
    const counts = await getOverviewCounts();
    res.status(200).json({
      success: true,
      message: 'Overview retrieved successfully!',
      data: counts,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: errorMessage(error) });
  }
}
