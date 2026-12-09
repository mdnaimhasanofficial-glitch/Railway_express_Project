import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../../../src/app';
import { createRoleSession, uniqueEmail, type TestSession } from '../../helpers';

// The users routes read the database lazily; without a reachable replica
// set the whole suite is skipped (auth test pattern).
const dbAvailable = await mongoose
  .connect(
    process.env.MONGODB_URI ??
      'mongodb://127.0.0.1:27017/railway_express_test?replicaSet=rs0',
    { serverSelectionTimeoutMS: 2000 },
  )
  .then(() => true)
  .catch(() => false);

async function createPassenger(name: string, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/sign-up/email').send({
    name,
    email,
    password: 'supersecret1',
  });
  expect(res.status).toBe(200);
  const id: unknown = res.body.user.id;
  if (typeof id !== 'string') throw new Error('sign-up returned no user id');
  return id;
}

afterAll(async () => {
  await mongoose.connection.db
    ?.collection('user')
    .deleteMany({ email: { $regex: '^(role-admin-test-|users-gate-)' } });
  await mongoose.disconnect();
});

describe.runIf(dbAvailable)('users admin routes', () => {
  let admin: TestSession;
  let passenger: TestSession;

  beforeAll(async () => {
    admin = await createRoleSession(app, 'users-gate-admin', 'admin');
    passenger = await createRoleSession(app, 'users-gate-passenger', 'passenger');
  });

  it('GET /api/users requires a session (401) and rejects passengers (403)', async () => {
    expect((await request(app).get('/api/users')).status).toBe(401);
    expect(
      (await request(app).get('/api/users').set('cookie', passenger.cookie)).status,
    ).toBe(403);
  });

  it('GET /api/users lists accounts with their roles for an admin', async () => {
    const email = uniqueEmail('role-admin-test-list');
    await createPassenger('List Tester', email);

    const res = await request(app).get('/api/users').set('cookie', admin.cookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const listed = res.body.data.find(
      (entry: { email: string }) => entry.email === email,
    );
    expect(listed).toMatchObject({ name: 'List Tester', role: 'passenger' });
    expect(typeof listed.id).toBe('string');
  });

  it('PATCH /api/users/:id/role assigns operator and persists it', async () => {
    const email = uniqueEmail('role-admin-test-promote');
    const id = await createPassenger('Promote Tester', email);

    const res = await request(app)
      .patch(`/api/users/${id}/role`)
      .set('cookie', admin.cookie)
      .send({ role: 'operator' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id, email, role: 'operator' });
    const stored = await mongoose.connection.db
      ?.collection('user')
      .findOne({ _id: new mongoose.Types.ObjectId(id) });
    expect(stored?.role).toBe('operator');
  });

  it('PATCH rejects a role outside the allow-list with 400', async () => {
    const email = uniqueEmail('role-admin-test-invalid');
    const id = await createPassenger('Invalid Role Tester', email);

    const res = await request(app)
      .patch(`/api/users/${id}/role`)
      .set('cookie', admin.cookie)
      .send({ role: 'root' });

    expect(res.status).toBe(400);
    const stored = await mongoose.connection.db
      ?.collection('user')
      .findOne({ _id: new mongoose.Types.ObjectId(id) });
    expect(stored?.role).toBe('passenger');
  });

  it('PATCH returns 404 for an unknown user id', async () => {
    const unknownId = new mongoose.Types.ObjectId().toString();

    const res = await request(app)
      .patch(`/api/users/${unknownId}/role`)
      .set('cookie', admin.cookie)
      .send({ role: 'admin' });

    expect(res.status).toBe(404);
  });
});
