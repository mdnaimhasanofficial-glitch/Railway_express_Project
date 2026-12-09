import type { Types } from 'mongoose';

import { getDatabase } from '../../shared/db/database';

type AuditLogDoc = {
  _id: Types.ObjectId;
  actorId: unknown;
  actorRole: unknown;
  action: unknown;
  target: unknown;
  reason: unknown;
  requestId: unknown;
  at: unknown;
};

const PROJECTION = {
  _id: 1,
  actorId: 1,
  actorRole: 1,
  action: 1,
  target: 1,
  reason: 1,
  requestId: 1,
  at: 1,
} as const;

/**
 * Append-only audit trail (docs/06 §13 `/admin/audit`). Read-only; the
 * writers land with the actions they log (dashboard doc §3).
 */
export async function listAuditLogs(): Promise<Record<string, unknown>[]> {
  const docs = await getDatabase()
    .collection<AuditLogDoc>('auditLogs')
    .find({}, { projection: { ...PROJECTION } })
    .sort({ at: -1 })
    .limit(100)
    .toArray();

  return docs.map((doc) => ({
    id: String(doc._id),
    actorId: doc.actorId,
    actorRole: doc.actorRole,
    action: doc.action,
    target: doc.target,
    reason: doc.reason,
    requestId: doc.requestId,
    at: doc.at,
  }));
}
