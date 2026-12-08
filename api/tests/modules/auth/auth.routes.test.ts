import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import app from '../../../src/app';

// Auth routes build their MongoDB handle lazily; without a reachable replica
// set the whole suite is skipped (foundation R6 pattern).
const dbAvailable = await mongoose
  .connect(
    process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/railway_express_test?replicaSet=rs0',
    {
      serverSelectionTimeoutMS: 2000,
    },
  )
  .then(() => true)
  .catch(() => false);

function uniqueEmail(prefix: string): string {
  return `signup-test-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

// File-level: both suites share the connection opened above.
afterAll(async () => {
  await mongoose.connection.db
    ?.collection('user')
    .deleteMany({ email: { $regex: '^(signup|signin)-test-' } });
  await mongoose.disconnect();
});

describe.runIf(dbAvailable)('POST /api/auth/sign-up/email', () => {
  it('creates an account with role passenger and a session cookie', async () => {
    const email = uniqueEmail('happy');

    const res = await request(app).post('/api/auth/sign-up/email').send({
      name: 'Test Passenger',
      email,
      password: 'supersecret1',
    });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
    expect(res.body.user.role).toBe('passenger');
    expect(res.body.token).toBeTruthy();
    expect(String(res.headers['set-cookie'])).toContain('session');
  });

  it('stores role passenger even when the client sends a role (server-owned field)', async () => {
    const email = uniqueEmail('role');

    const res = await request(app).post('/api/auth/sign-up/email').send({
      name: 'Sneaky User',
      email,
      password: 'supersecret1',
      role: 'admin',
    });

    expect(res.status).toBe(200);
    const stored = await mongoose.connection.db?.collection('user').findOne({ email });
    expect(stored?.role).toBe('passenger');
  });

  it('rejects a duplicate email with 422 and does not create a second account', async () => {
    const email = uniqueEmail('dup');
    const first = await request(app).post('/api/auth/sign-up/email').send({
      name: 'First User',
      email,
      password: 'supersecret1',
    });
    expect(first.status).toBe(200);

    const second = await request(app).post('/api/auth/sign-up/email').send({
      name: 'Second User',
      email,
      password: 'supersecret1',
    });

    expect(second.status).toBe(422);
    expect(second.body.code).toBe('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL');
    const count = await mongoose.connection.db?.collection('user').countDocuments({ email });
    expect(count).toBe(1);
  });

  it('rejects a malformed email with 400 (validation failure)', async () => {
    const res = await request(app).post('/api/auth/sign-up/email').send({
      name: 'No Valid Email',
      email: 'not-an-email',
      password: 'supersecret1',
    });

    expect(res.status).toBe(400);
  });

  it('rejects a password shorter than 8 characters with 400', async () => {
    const res = await request(app)
      .post('/api/auth/sign-up/email')
      .send({
        name: 'Short Password',
        email: uniqueEmail('shortpw'),
        password: 'short',
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PASSWORD_TOO_SHORT');
  });

  it('rejects a name shorter than 2 characters with 400 (server-side rule)', async () => {
    const res = await request(app)
      .post('/api/auth/sign-up/email')
      .send({
        name: 'A',
        email: uniqueEmail('shortname'),
        password: 'supersecret1',
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_NAME');
  });

  it('lets better-auth own unknown /api/auth paths (not the app 404)', async () => {
    const res = await request(app).get('/api/auth/definitely-not-a-route');

    expect(res.status).toBe(404);
    expect(res.headers['content-type'] ?? '').not.toContain('text/html');
  });
});

async function createAccount(email: string): Promise<void> {
  const res = await request(app).post('/api/auth/sign-up/email').send({
    name: 'Sign In Fixture',
    email,
    password: 'supersecret1',
  });
  expect(res.status).toBe(200);
}

describe.runIf(dbAvailable)('POST /api/auth/sign-in/email', () => {
  it('signs in with valid credentials and sets a session cookie (WF-002 S1)', async () => {
    const email = uniqueEmail('happy-signin');
    await createAccount(email);

    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'supersecret1' });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
    expect(res.body.user.role).toBe('passenger');
    expect(res.body.token).toBeTruthy();
    expect(String(res.headers['set-cookie'])).toContain('session');
  });

  it('returns the identical 401 for an unknown email and a wrong password (WF-002 F1)', async () => {
    const email = uniqueEmail('known-signin');
    await createAccount(email);

    const unknownEmail = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: uniqueEmail('no-such-user'), password: 'whatever123' });
    const wrongPassword = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'wrong-password-1' });

    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.body.code).toBe('INVALID_EMAIL_OR_PASSWORD');
    expect(wrongPassword.body.code).toBe('INVALID_EMAIL_OR_PASSWORD');
    expect(unknownEmail.body.message).toBe(wrongPassword.body.message);
  });

  it('rejects a suspended account with 403 ACCOUNT_SUSPENDED and no session (WF-002 F2)', async () => {
    const email = uniqueEmail('suspended-signin');
    await createAccount(email);
    // Suspension UI is step 4 (D9) — the test flips the server-owned field directly.
    await mongoose.connection.db
      ?.collection('user')
      .updateOne({ email }, { $set: { status: 'SUSPENDED' } });

    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'supersecret1' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('locks the email after 5 failed attempts with 429 RATE_LIMITED and Retry-After (WF-002 F3)', async () => {
    const email = uniqueEmail('ratelimit-signin');
    await createAccount(email);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await request(app)
        .post('/api/auth/sign-in/email')
        .send({ email, password: 'wrong-password-1' });
      expect(failed.status).toBe(401);
    }

    // Locked now: even the correct password is rejected until the window passes.
    const blocked = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'supersecret1' });

    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
    expect(blocked.body.retryAfter).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('rejects a malformed email with 400 INVALID_EMAIL (validation failure)', async () => {
    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'not-an-email', password: 'supersecret1' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_EMAIL');
  });
});
