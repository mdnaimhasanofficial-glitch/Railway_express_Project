import mongoose from 'mongoose';
import request from 'supertest';
import type { Express } from 'express';

import type { UserRole } from '../src/shared/roles';

export interface TestSession {
  cookie: string;
  id: string;
}

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function sessionCookie(setCookie: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookie)
    ? setCookie
    : setCookie === undefined
      ? []
      : [setCookie];
  const session = cookies.find((value) => value.includes('session'));
  if (session === undefined) throw new Error('sign-up set no session cookie');
  const [pair] = session.split(';');
  if (pair === undefined) throw new Error('sign-up set an empty session cookie');
  return pair;
}

/**
 * Signs up a fresh account and returns its session cookie. Non-passenger
 * roles are written straight into the DB (auth test pattern) — role
 * assignment itself is PM-007 and covered by the users route tests.
 */
export async function createRoleSession(
  app: Express,
  prefix: string,
  role: UserRole,
): Promise<TestSession> {
  const res = await request(app).post('/api/auth/sign-up/email').send({
    name: `Role Tester ${role}`,
    email: uniqueEmail(prefix),
    password: 'supersecret1',
  });
  if (res.status !== 200) throw new Error(`sign-up failed: ${res.status}`);

  const id: unknown = res.body.user.id;
  if (typeof id !== 'string') throw new Error('sign-up returned no user id');

  if (role !== 'passenger') {
    await mongoose.connection.db
      ?.collection('user')
      .updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { role } });
  }

  return { cookie: sessionCookie(res.headers['set-cookie']), id };
}
