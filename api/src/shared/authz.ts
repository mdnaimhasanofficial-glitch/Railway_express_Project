import type { NextFunction, Request, Response } from 'express';
import { getAuth } from '../modules/auth/auth';
import { isUserRole, type UserRole } from './roles';

/** Express header values can be string[] (set-cookie); Headers wants strings. */
function toHeaders(req: Request): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    }
  }
  return headers;
}

/**
 * Role gate for the dashboard APIs (dashboard doc §3): 401 without a
 * session, 403 with the wrong role (WF-010 F1). Runs better-auth's own
 * session lookup server-side — the UI is never the gate (AGENTS 5).
 */
export function requireRole(...roles: readonly UserRole[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    let session: Awaited<ReturnType<ReturnType<typeof getAuth>['api']['getSession']>>;
    try {
      session = await getAuth().api.getSession({ headers: toHeaders(req) });
    } catch {
      // getAuth() only throws when the database is not connected.
      res.status(500).json({ success: false, message: 'Service unavailable' });
      return;
    }

    if (session === null) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const role = session.user.role;
    if (!isUserRole(role) || !roles.includes(role)) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    next();
  };
}
