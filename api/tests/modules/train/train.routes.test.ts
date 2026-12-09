import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../../../src/app';
import { createRoleSession, type TestSession } from '../../helpers';

// The train routes read MongoDB lazily; without a reachable replica set
// the whole suite is skipped (auth test pattern).
const dbAvailable = await mongoose
  .connect(
    process.env.MONGODB_URI ??
      'mongodb://127.0.0.1:27017/railway_express_test?replicaSet=rs0',
    { serverSelectionTimeoutMS: 2000 },
  )
  .then(() => true)
  .catch(() => false);

const RUN = Date.now().toString(36);

afterAll(async () => {
  await mongoose.connection.db
    ?.collection('trains')
    .deleteMany({ trainNumber: { $regex: `^TRN-${RUN}` } });
  await mongoose.connection.db
    ?.collection('user')
    .deleteMany({ email: { $regex: '^trains-' } });
  await mongoose.disconnect();
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Collect the `trainNumber` of every row in a `{ data }` list payload. */
function readTrainNumbers(payload: unknown): string[] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return [];
  const numbers: string[] = [];
  for (const entry of payload.data) {
    if (isRecord(entry) && typeof entry.trainNumber === 'string') {
      numbers.push(entry.trainNumber);
    }
  }
  return numbers;
}

function trainPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    trainName: 'Trains Test Express',
    trainNumber: `TRN-${RUN}`,
    source: 'Dhaka',
    destination: 'Chattogram',
    departureTime: '08:30',
    arrivalTime: '14:15',
    ticketPrice: 1250,
    availableSeats: 60,
    isActive: true,
    ...overrides,
  };
}

describe.runIf(dbAvailable)('POST /api/trains (admin-only, PM-020)', () => {
  let passenger: TestSession;
  let operator: TestSession;
  let admin: TestSession;

  beforeAll(async () => {
    passenger = await createRoleSession(app, 'trains-passenger', 'passenger');
    operator = await createRoleSession(app, 'trains-operator', 'operator');
    admin = await createRoleSession(app, 'trains-admin', 'admin');
  });

  it('GET /api/trains is public and returns an array (PM-022)', async () => {
    const res = await request(app).get('/api/trains');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('401 without a session', async () => {
    const res = await request(app).post('/api/trains').send(trainPayload());

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('403 for a passenger', async () => {
    const res = await request(app)
      .post('/api/trains')
      .set('cookie', passenger.cookie)
      .send(trainPayload());

    expect(res.status).toBe(403);
  });

  it('403 for an operator (train.view ≠ train.manage)', async () => {
    const res = await request(app)
      .post('/api/trains')
      .set('cookie', operator.cookie)
      .send(trainPayload());

    expect(res.status).toBe(403);
  });

  it('admin creates a train and it appears in the list', async () => {
    const payload = trainPayload();
    const res = await request(app)
      .post('/api/trains')
      .set('cookie', admin.cookie)
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);

    const list = await request(app).get('/api/trains');
    expect(readTrainNumbers(list.body)).toContain(payload.trainNumber);
  });

  it('missing required fields → 400 and nothing stored', async () => {
    // `trainName: undefined` drops the key from the JSON body.
    const payload = trainPayload({ trainNumber: `TRN-${RUN}-invalid`, trainName: undefined });
    const res = await request(app)
      .post('/api/trains')
      .set('cookie', admin.cookie)
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);

    const list = await request(app).get('/api/trains');
    expect(readTrainNumbers(list.body)).not.toContain(payload.trainNumber);
  });

  it('duplicate trainNumber → 400', async () => {
    const res = await request(app)
      .post('/api/trains')
      .set('cookie', admin.cookie)
      .send(trainPayload());

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Train already exists!');
  });
});
