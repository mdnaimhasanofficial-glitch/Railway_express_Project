import type { Types } from 'mongoose';

import { getDatabase } from '../../shared/db/database';

/** Lean oversight projection (PM-014) — no passenger NID data in list views. */
type BookingDoc = {
  _id: Types.ObjectId;
  pnr: unknown;
  status: unknown;
  serviceDate: unknown;
  od: unknown;
  fare: unknown;
  createdAt: unknown;
};

const PROJECTION = {
  _id: 1,
  pnr: 1,
  status: 1,
  serviceDate: 1,
  od: 1,
  fare: 1,
  createdAt: 1,
} as const;

/**
 * Read-only oversight list (docs/06 §13 `/admin/bookings`). The bookings
 * feature does not exist yet, so the collection is simply empty — no
 * fabricated rows (dashboard doc §3).
 */
export async function listBookings(): Promise<Record<string, unknown>[]> {
  const docs = await getDatabase()
    .collection<BookingDoc>('bookings')
    .find({}, { projection: { ...PROJECTION } })
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray();

  return docs.map((doc) => ({
    id: String(doc._id),
    pnr: doc.pnr,
    status: doc.status,
    serviceDate: doc.serviceDate,
    od: doc.od,
    fare: doc.fare,
    createdAt: doc.createdAt,
  }));
}
