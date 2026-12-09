import type { Request, Response } from 'express';
import { z } from 'zod';
import { USER_ROLES } from '../../shared/roles';
import {
  UserNotFoundError,
  assignRole,
  listUsers,
} from './users.service';

// D4: the body carries the role and nothing else.
const assignRoleBody = z.object({ role: z.enum(USER_ROLES) });

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

export async function getUsers(_req: Request, res: Response): Promise<void> {
  try {
    const users = await listUsers();
    res.status(200).json({
      success: true,
      message: 'Users retrieved successfully!',
      data: users,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: errorMessage(error) });
  }
}

export async function patchUserRole(req: Request, res: Response): Promise<void> {
  const parsed = assignRoleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: 'role must be one of: passenger, operator, admin',
    });
    return;
  }

  try {
    if (typeof req.params.id !== 'string') throw new UserNotFoundError();
    const user = await assignRole(req.params.id, parsed.data.role);
    res.status(200).json({
      success: true,
      message: 'Role updated successfully!',
      data: user,
    });
  } catch (error) {
    if (error instanceof UserNotFoundError) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }
    res.status(500).json({ success: false, message: errorMessage(error) });
  }
}
