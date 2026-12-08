import { mongodbAdapter } from '@better-auth/mongo-adapter';
import mongoose from 'mongoose';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { signInRateLimitAfter, signInRateLimitBefore } from './sign-in-rate-limit';

/** D9 / WF-002 F2: only SUSPENDED blocks sign-in; users created before step 2 have no field. */
function isSuspended(user: unknown): boolean {
  if (typeof user !== 'object' || user === null || !('status' in user)) {
    return false;
  }
  return user.status === 'SUSPENDED';
}

function createAuthInstance() {
  const db = mongoose.connection.db;
  if (db === undefined) {
    throw new Error('Auth requires a connected database: run connectDatabase() first');
  }

  return betterAuth({
    // client enables replica-set transactions → no partial account (WF-001 F3)
    database: mongodbAdapter(db, { client: mongoose.connection.getClient() }),
    emailAndPassword: {
      enabled: true,
    },
    user: {
      additionalFields: {
        role: {
          type: ['passenger', 'operator', 'admin'],
          required: false,
          defaultValue: 'passenger',
          input: false, // server-owned: clients cannot set a role at signup (AGENTS 5)
        },
        status: {
          type: ['ACTIVE', 'SUSPENDED', 'UNVERIFIED'],
          required: false,
          defaultValue: 'UNVERIFIED', // doc 05; UNVERIFIED blocking rides with email verification (D8/D9)
          input: false, // server-owned: only the admin dashboard (step 4) flips status
        },
      },
    },
    // WF-002 F1/F3: per-account sign-in limit (per-IP is better-auth's built-in, D10)
    hooks: {
      before: signInRateLimitBefore,
      after: signInRateLimitAfter,
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // better-auth only checks name is a string; WF-001 requires a format check
            if (user.name.trim().length < 2) {
              throw APIError.from('BAD_REQUEST', {
                message: 'Name must be at least 2 characters',
                code: 'INVALID_NAME',
              });
            }
            return { data: user };
          },
        },
      },
      session: {
        create: {
          // WF-002 F2: no session for suspended accounts. Runs inside sign-in
          // after password verification, so a 403 cannot probe account status.
          // ctx is the live endpoint context; without it (no HTTP request in
          // flight) no session is being issued anyway.
          before: async (session, ctx) => {
            const user = await ctx?.context.internalAdapter.findUserById(session.userId);
            if (isSuspended(user)) {
              throw APIError.from('FORBIDDEN', {
                message: 'This account has been suspended. Contact support for help.',
                code: 'ACCOUNT_SUSPENDED',
              });
            }
          },
        },
      },
    },
  });
}

type Auth = ReturnType<typeof createAuthInstance>;

let instance: Auth | undefined;

/**
 * Built on first request, not at import: the MongoDB handle only exists after
 * connectDatabase() runs (server.ts boots DB before listening), and tests
 * assemble the app without a database.
 */
export function getAuth(): Auth {
  if (instance === undefined) {
    instance = createAuthInstance();
  }
  return instance;
}
