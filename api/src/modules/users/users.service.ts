import mongoose, { Types } from 'mongoose';

import { isUserRole, type UserRole } from '../../shared/roles';

export interface ListedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: string;
}

/** WF-010 F2: a role target that does not exist (or a malformed id). */
export class UserNotFoundError extends Error {
  override readonly name = 'UserNotFoundError';
}

/** Shape of the fields this module reads off better-auth's `user` docs. */
type UserDoc = {
  _id: Types.ObjectId;
  name: unknown;
  email: unknown;
  role: unknown;
  status: unknown;
};

/**
 * better-auth owns the `user` collection (no Mongoose model of our own —
 * D5). The handle only exists after connectDatabase(), so it is read
 * per call: tests assemble the app without a database (getAuth pattern).
 */
function userCollection() {
  const db = mongoose.connection.db;
  if (db === undefined) {
    throw new Error('Users require a connected database: run connectDatabase() first');
  }
  return db.collection<UserDoc>('user');
}

/** Doc 05 defaults: a missing role reads as passenger, status as UNVERIFIED. */
function toListedUser(doc: UserDoc): ListedUser | null {
  if (typeof doc.name !== 'string' || typeof doc.email !== 'string') return null;
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    role: isUserRole(doc.role) ? doc.role : 'passenger',
    status: typeof doc.status === 'string' ? doc.status : 'UNVERIFIED',
  };
}

export async function listUsers(): Promise<ListedUser[]> {
  const docs = await userCollection()
    .find({}, { projection: { _id: 1, name: 1, email: 1, role: 1, status: 1, createdAt: 1 } })
    .sort({ createdAt: -1 })
    .toArray();

  const users: ListedUser[] = [];
  for (const doc of docs) {
    const user = toListedUser(doc);
    if (user !== null) users.push(user);
  }
  return users;
}

/** PM-007: role is written only here, from the allow-listed enum (D4). */
export async function assignRole(id: string, role: UserRole): Promise<ListedUser> {
  if (!Types.ObjectId.isValid(id)) throw new UserNotFoundError();

  const updated = await userCollection().findOneAndUpdate(
    { _id: new Types.ObjectId(id) },
    { $set: { role } },
    { returnDocument: 'after' },
  );
  if (updated === null) throw new UserNotFoundError();

  const user = toListedUser(updated);
  if (user === null) throw new UserNotFoundError();
  return user;
}
