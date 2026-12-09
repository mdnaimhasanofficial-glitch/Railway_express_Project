import { Router } from 'express';
import { requireRole } from '../../shared/authz';
import { getUsers, patchUserRole } from './users.controller';

// PM-042 (user.list) / PM-007 (role.assign): admin only (dashboard doc §3).
export const usersRouter = Router();

usersRouter.get('/', requireRole('admin'), getUsers);
usersRouter.patch('/:id/role', requireRole('admin'), patchUserRole);
