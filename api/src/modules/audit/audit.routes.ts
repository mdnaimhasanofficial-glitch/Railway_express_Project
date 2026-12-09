import { Router } from 'express';
import { requireRole } from '../../shared/authz';
import { getAuditLogs } from './audit.controller';

export const auditRouter = Router();

// PM-041 auditLog.view: admin only.
auditRouter.get('/', requireRole('admin'), getAuditLogs);
