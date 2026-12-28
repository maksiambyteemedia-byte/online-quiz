import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  findUser: vi.fn(),
  createUser: vi.fn(),
}));

vi.mock("@/lib/auth/auth", () => ({ signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/auth/password", () => ({
  hashPassword: async () => "hash",
  verifyPassword: async () => true,
}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ appUrl: "http://localhost" }) }));
vi.mock("@/lib/server/email", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("@/lib/server/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/server/rate-limit", () => ({
  rateLimit: async () => ({ ok: true }),
  rateLimitAll: async () => ({ ok: true }),
  rateLimitKey: (...parts: string[]) => parts.join(":"),
}));
vi.mock("@/lib/server/request-context", () => ({
  getRequestContext: async () => ({ ip: "127.0.0.1", userAgent: null }),
}));
vi.mock("@/features/settings/settings", () => ({ getSetting: async () => true }));
vi.mock("@/features/notifications/notification-service", () => ({}));
vi.mock("@/features/notifications/queue", () => ({ notifyAfterResponse: vi.fn() }));
vi.mock("./auth-tokens", () => ({
  issueAuthToken: async () => "token",
  consumeAuthToken: vi.fn(),
}));
vi.mock("@/lib/server/db", () => ({
  db: {
    user: { findUnique: mocks.findUser, create: mocks.createUser },
    role: { findUniqueOrThrow: async () => ({ id: "role" }) },
  },
}));

const { registerAction } = await import("./actions");

const input = {
  name: "New Teacher",
  email: "new@example.com",
  password: "A-long-passw0rd-1",
  confirmPassword: "A-long-passw0rd-1",
  role: "TEACHER" as const,
  batchId: "",
};
const accounts = {
  new: null,
  unconfirmed: { id: "u1", name: "Old", emailVerifiedAt: null },
  confirmed: { id: "u1", name: "Old", emailVerifiedAt: new Date() },
};

describe("signing up when the email cannot be sent", () => {
  beforeEach(() => {
    mocks.createUser.mockResolvedValue({ id: "u2" });
  });

  it("says so, in the same words whether or not the account exists", async () => {
    mocks.sendEmail.mockResolvedValue({ status: "FAILED", error: "SMTP is down" });
    for (const account of Object.values(accounts)) {
      mocks.findUser.mockResolvedValue(account);
      expect(await registerAction(input)).toEqual({
        ok: false,
        error: "We could not send the confirmation email. Wait a few minutes, then sign up again.",
      });
    }
  });

  it("answers the same for every account when it was sent", async () => {
    mocks.sendEmail.mockResolvedValue({ status: "SENT", providerId: null });
    for (const account of Object.values(accounts)) {
      mocks.findUser.mockResolvedValue(account);
      expect(await registerAction(input)).toMatchObject({
        ok: true,
        message: expect.stringContaining("We've sent a confirmation link") as string,
      });
    }
  });
});
