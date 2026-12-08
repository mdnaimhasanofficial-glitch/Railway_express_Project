import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api';

/**
 * WF-002 F1/F3: per-account rate limit for POST /api/auth/sign-in/email.
 *
 * Counts *failed* attempts per email — the after hook sees better-auth's 401 —
 * and the before hook blocks a locked-out email with 429 before credentials
 * are checked. Per-IP limiting stays with better-auth's built-in limiter
 * (D10 in docs/features/auth.md). Thresholds come from env at request time
 * (T-01.1: config, not code; dotenv has run by then).
 */
const DEFAULT_MAX_FAILED_ATTEMPTS = 5;
const DEFAULT_FAILURE_WINDOW_SECONDS = 900;

type FailureWindow = {
  failedAttempts: number;
  expiresAt: number;
};

// In-memory like better-auth's own dev limiter: one process, cleared on
// restart (D10). Move to a shared store if the API runs multi-instance.
const failureWindows = new Map<string, FailureWindow>();

function readPositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function limits(): { maxAttempts: number; windowMs: number } {
  const windowSeconds = readPositiveInt(
    process.env.SIGN_IN_FAILURE_WINDOW_SECONDS,
    DEFAULT_FAILURE_WINDOW_SECONDS,
  );
  return {
    maxAttempts: readPositiveInt(
      process.env.SIGN_IN_MAX_FAILED_ATTEMPTS,
      DEFAULT_MAX_FAILED_ATTEMPTS,
    ),
    windowMs: windowSeconds * 1000,
  };
}

function readEmail(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('email' in body)) {
    return null;
  }
  const { email } = body;
  if (typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

function pruneExpired(now: number): void {
  for (const [key, window] of failureWindows) {
    if (window.expiresAt <= now) failureWindows.delete(key);
  }
}

function isInvalidCredentials(returned: unknown): boolean {
  if (!isAPIError(returned)) return false;
  const body: unknown = returned.body;
  if (typeof body !== 'object' || body === null || !('code' in body)) {
    return false;
  }
  return returned.statusCode === 401 && body.code === 'INVALID_EMAIL_OR_PASSWORD';
}

function registerFailure(email: string): void {
  const now = Date.now();
  const { maxAttempts, windowMs } = limits();
  pruneExpired(now);
  const existing = failureWindows.get(email);
  if (existing !== undefined) {
    existing.failedAttempts += 1;
    if (existing.failedAttempts === maxAttempts) {
      // WF-002 F3 audit line: logged once when the limit is reached, not on
      // every blocked request (a blocked flood would bury it).
      console.warn(
        `[auth] sign-in rate limit reached for ${email} (${existing.failedAttempts} failed attempts)`,
      );
    }
    return;
  }
  failureWindows.set(email, { failedAttempts: 1, expiresAt: now + windowMs });
}

/** better-auth `hooks.before`: reject a locked-out email before credential checks. */
export const signInRateLimitBefore = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== '/sign-in/email') return;
  const email = readEmail(ctx.body);
  if (email === null) return;

  const now = Date.now();
  pruneExpired(now);
  const window = failureWindows.get(email);
  const { maxAttempts } = limits();
  if (window === undefined || window.failedAttempts < maxAttempts) return;

  const retryAfter = Math.max(1, Math.ceil((window.expiresAt - now) / 1000));
  throw new APIError(
    'TOO_MANY_REQUESTS',
    {
      code: 'RATE_LIMITED',
      message: `Too many sign-in attempts. Try again in ${retryAfter} seconds.`,
      retryAfter,
    },
    { 'Retry-After': String(retryAfter) },
  );
});

/** better-auth `hooks.after`: count the 401, clear the counter on success. */
export const signInRateLimitAfter = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== '/sign-in/email') return;
  const email = readEmail(ctx.body);
  if (email === null) return;

  const returned: unknown = ctx.context.returned;
  if (isInvalidCredentials(returned)) {
    registerFailure(email);
  } else if (returned !== undefined && !isAPIError(returned)) {
    // Only failures count: a successful sign-in resets the window (WF-002 F1).
    failureWindows.delete(email);
  }
});
