import type { Request, Response } from 'express';
import { listAuditLogs } from './audit.service';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

export async function getAuditLogs(_req: Request, res: Response): Promise<void> {
  try {
    const logs = await listAuditLogs();
    res.status(200).json({
      success: true,
      message: 'Audit logs retrieved successfully!',
      data: logs,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: errorMessage(error) });
  }
}
