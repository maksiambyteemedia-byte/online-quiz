/** Pure helpers for fixed-window rate limiting (tested in isolation). */

export type RateLimitRule = {
  /** Max requests allowed per window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
};

export function windowStartFor(now: Date, windowSeconds: number): Date {
  const windowMs = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  /** Seconds until the current window resets (0 when allowed). */
  retryAfterSeconds: number;
};

export function evaluateRateLimit(
  count: number,
  rule: RateLimitRule,
  windowStart: Date,
  now: Date,
): RateLimitResult {
  const ok = count <= rule.limit;
  const resetAt = windowStart.getTime() + rule.windowSeconds * 1000;
  return {
    ok,
    remaining: Math.max(0, rule.limit - count),
    retryAfterSeconds: ok ? 0 : Math.max(1, Math.ceil((resetAt - now.getTime()) / 1000)),
  };
}

/** Central catalogue so limits are reviewable in one place. */
export const RATE_LIMITS = {
  // High enough for a whole class behind one campus or lab address to sign in at once.
  loginPerIp: { limit: 300, windowSeconds: 15 * 60 },
  // The strict limit is per email *and* address, so a stranger cannot lock the owner out.
  loginPerEmailIp: { limit: 5, windowSeconds: 15 * 60 },
  // A looser ceiling against guessing one account from many addresses.
  loginPerEmail: { limit: 50, windowSeconds: 15 * 60 },
  // A whole class signs up, asks for links and confirms from one address too. The strict limits
  // are per email, so nobody's inbox can be flooded.
  registerPerIp: { limit: 200, windowSeconds: 60 * 60 },
  registerPerEmail: { limit: 5, windowSeconds: 60 * 60 },
  emailLinkPerIp: { limit: 60, windowSeconds: 15 * 60 },
  emailLinkPerEmail: { limit: 3, windowSeconds: 15 * 60 },
  // Tokens are long and random, so guessing is hopeless; this only stops runaway clients.
  tokenConsumePerIp: { limit: 200, windowSeconds: 15 * 60 },
  // Confirming an email also asks for the password: few guesses per link.
  verifyPerToken: { limit: 10, windowSeconds: 15 * 60 },
  changePasswordPerUser: { limit: 5, windowSeconds: 15 * 60 },
  // Autosave is debounced (~1 request per answer change); this only stops runaway clients.
  answersPerAttempt: { limit: 900, windowSeconds: 10 * 60 },
  eventsPerAttempt: { limit: 200, windowSeconds: 10 * 60 },
  startPerUser: { limit: 30, windowSeconds: 10 * 60 },
  // Admin invitations and password-reset emails sent on someone's behalf.
  adminEmailsPerAdmin: { limit: 60, windowSeconds: 60 * 60 },
  // PDF and spreadsheet generation are the most CPU-heavy requests a user can make.
  downloadsPerUser: { limit: 60, windowSeconds: 10 * 60 },
  // Question pictures are decoded and re-encoded on upload (CPU) and stored in the database.
  imageUploadsPerUser: { limit: 60, windowSeconds: 60 * 60 },
  // Reading a question paper is a paid AI request of a minute or more.
  paperDraftsPerUser: { limit: 20, windowSeconds: 60 * 60 },
  questionFilesPerUser: { limit: 60, windowSeconds: 60 * 60 },
  // Photos of handwritten answers: a few pages per written question, plus retakes of blurry ones.
  answerPhotosPerAttempt: { limit: 120, windowSeconds: 60 * 60 },
} as const satisfies Record<string, RateLimitRule>;
