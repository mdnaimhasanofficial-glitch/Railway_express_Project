import { Router } from 'express';
import { requireRole } from '../../shared/authz';
import { getOverview } from './dashboard.controller';

export const dashboardRouter = Router();

// PM-040 dashboard.view: admin full, operator ops subset, passenger none.
dashboardRouter.get('/dashboard/overview', requireRole('admin', 'operator'), getOverview);
