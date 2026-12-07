import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { connectDatabase } from '../../../src/shared/db/database';

describe('connectDatabase', () => {
  it('rejects loudly for an unreachable URI', async () => {
    const original = process.env.MONGODB_URI;
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/test?serverSelectionTimeoutMS=200';
    try {
      await expect(connectDatabase()).rejects.toThrow();
    } finally {
      if (original === undefined) {
        delete process.env.MONGODB_URI;
      } else {
        process.env.MONGODB_URI = original;
      }
    }
  });

  it(
    'connects to a replica set — auto-skipped when none is reachable (R6)',
    { timeout: 15_000 },
    async (ctx) => {
      dotenv.config();
      if (process.env.MONGODB_URI === undefined) {
        ctx.skip();
        return;
      }

      try {
        await connectDatabase();
      } catch {
        ctx.skip();
        return;
      }
      try {
        const db = mongoose.connection.db;
        expect(db).not.toBeNull();
        if (db != null) {
          const hello = await db.admin().command({ hello: 1 });
          expect(typeof hello.setName).toBe('string');
        }
      } finally {
        await mongoose.disconnect();
      }
    },
  );
});
