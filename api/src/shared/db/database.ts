import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();
export class ReplicaSetUnavailableError extends Error {
  override readonly name = 'ReplicaSetUnavailableError';
}

export async function connectDatabase() {
  try {
    const db = await mongoose.connect(process.env.MONGODB_URI as string);

    if (db == null) {
      throw new Error('MongoDB connected without a database handle');
    }
  } catch (error) {
    await mongoose.disconnect().catch(() => undefined);
    throw error;
  }
}

/** Connected database handle for module services (getAuth pattern: read per call). */
export function getDatabase() {
  const db = mongoose.connection.db;
  if (db === undefined) {
    throw new Error('Database is not connected: run connectDatabase() first');
  }
  return db;
}
