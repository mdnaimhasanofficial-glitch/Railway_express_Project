import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../../src/app';
import { createRoleSession, type TestSession } from '../helpers';

// Gated routes build their MongoDB handle lazily; without a reachable
// replica set the whole suite is skipped (auth test pattern).
const dbAvailable = await mongoose
  .connect(
    process.env.MONGODB_URI ??
      'mongodb://127.0.0.1:27017/railway_express_test?replicaSet=rs0',
    { serverSelectionTimeoutMS: 2000 },
  )
  .then(() => true)
  .catch(() => false);

afterAll(async () => {
  await mongoose.connection.db
    ?.collection('user')
    .deleteMany({ email: { $regex: '^(passenger-|operator-|admin-|matrix-)' } });
  await mongoose.disconnect();
});

type StaffRole = 'admin' | 'operator';

interface EndpointCase {
  label: string;
  call: (cookie?: string) => ReturnType<typeof get>;
  allowed: readonly StaffRole[];
}

/** Built after beforeAll so the role-assign PATCH targets a real account. */
let roleAssignUrl = '/api/users/000000000000000000000000/role';

function get(url: string, cookie?: string) {
  const req = request(app).get(url);
  if (cookie !== undefined) req.set('cookie', cookie);
  return req;
}

function patch(url: string, cookie?: string, body?: Record<string, string>) {
  const req = request(app).patch(url);
  if (cookie !== undefined) req.set('cookie', cookie);
  if (body !== undefined) req.send(body);
  return req;
}

function endpoints(): EndpointCase[] {
  return [
    { label: 'GET /api/users', call: (cookie) => get('/api/users', cookie), allowed: ['admin'] },
    {
      label: 'PATCH /api/users/:id/role',
      call: (cookie) => patch(roleAssignUrl, cookie, { role: 'passenger' }),
      allowed: ['admin'],
    },
    {
      label: 'GET /api/dashboard/overview',
      call: (cookie) => get('/api/dashboard/overview', cookie),
      allowed: ['admin', 'operator'],
    },
    {
      label: 'GET /api/schedules',
      call: (cookie) => get('/api/schedules', cookie),
      allowed: ['admin', 'operator'],
    },
    {
      label: 'GET /api/bookings',
      call: (cookie) => get('/api/bookings', cookie),
      allowed: ['admin', 'operator'],
    },
    {
      label: 'GET /api/payment/refunds',
      call: (cookie) => get('/api/payment/refunds', cookie),
      allowed: ['admin', 'operator'],
    },
    { label: 'GET /api/audit', call: (cookie) => get('/api/audit', cookie), allowed: ['admin'] },
  ];
}

describe.runIf(dbAvailable)('requireRole on the dashboard APIs', () => {
  let passenger: TestSession;
  let operator: TestSession;
  let admin: TestSession;

  beforeAll(async () => {
    passenger = await createRoleSession(app, 'matrix-passenger', 'passenger');
    operator = await createRoleSession(app, 'matrix-operator', 'operator');
    admin = await createRoleSession(app, 'matrix-admin', 'admin');
    roleAssignUrl = `/api/users/${passenger.id}/role`;
  });

  for (const endpoint of endpoints()) {
    it(`${endpoint.label}: 401 without a session`, async () => {
      const res = await endpoint.call();
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it(`${endpoint.label}: 403 for a passenger`, async () => {
      const res = await endpoint.call(passenger.cookie);
      expect(res.status).toBe(403);
    });

    it(`${endpoint.label}: role matrix for operator and admin`, async () => {
      const operatorRes = await endpoint.call(operator.cookie);
      expect(operatorRes.status).toBe(endpoint.allowed.includes('operator') ? 200 : 403);

      const adminRes = await endpoint.call(admin.cookie);
      expect(adminRes.status).toBe(endpoint.allowed.includes('admin') ? 200 : 403);
    });
  }

  it('GET /api/dashboard/overview returns real counts (no fabricated data)', async () => {
    const res = await get('/api/dashboard/overview', operator.cookie);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      tripsToday: expect.any(Number),
      paymentExceptions: expect.any(Number),
      refundQueue: expect.any(Number),
      expiringHolds: expect.any(Number),
    });
  });

  for (const name of ['schedules', 'bookings', 'refunds', 'audit']) {
    it(`GET list endpoint for ${name} returns an array`, async () => {
      const endpoint = endpoints().find((entry) => entry.label.includes(name));
      expect(endpoint).toBeDefined();
      if (endpoint === undefined) return;

      const res = await endpoint.call(admin.cookie);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  }
});
