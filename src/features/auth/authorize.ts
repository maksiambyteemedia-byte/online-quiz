import "server-only";
import type { User } from "next-auth";
import {
  AccountPendingError,
  AccountSuspendedError,
  BatchMismatchError,
  BatchRequiredError,
  EmailNotVerifiedError,
  InvalidCredentialsError,
  LoginRateLimitedError,
  StudentIdRequiredError,
} from "@/lib/auth/errors";
import { notifyBatchRequest } from "@/features/notifications/notification-service";
import { notifyAfterResponse } from "@/features/notifications/queue";
import { checkLoginBatch } from "@/lib/auth/login-batch";
import { verifyAgainstDummy, verifyPassword } from "@/lib/auth/password";
import { audit } from "@/lib/server/audit";
import { clientIpFrom, userAgentFrom } from "@/lib/server/client-ip";
import { db } from "@/lib/server/db";
import { rateLimit, rateLimitAll, rateLimitKey } from "@/lib/server/rate-limit";
import { RATE_LIMITS } from "@/lib/server/rate-limit-window";
import { loginSchema } from "@/lib/validation/auth";
import { batchFor } from "./student-identity";

/** Keeps what a student in no batch wrote, and puts them on that batch's waiting list if it is clear. */
async function askToJoin(studentId: string, text: string): Promise<void> {
  const group = await batchFor(db, text);
  await db.user.update({ where: { id: studentId }, data: { batchText: text } });
  if (group) {
    await db.groupMember.createMany({
      data: [{ groupId: group.id, studentId, approvedAt: null }],
      skipDuplicates: true,
    });
  }
  notifyAfterResponse("batch request", () => notifyBatchRequest(db, studentId));
}

/**
 * Credentials check used by Auth.js. Rate limiting lives *here* (not only in the login
 * Server Action) because Auth.js also exposes POST /api/auth/callback/credentials directly.
 */
export async function authorizeCredentials(
  raw: Partial<Record<string, unknown>>,
  request: Request,
): Promise<User | null> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) throw new InvalidCredentialsError();
  const { login, password, batch: written } = parsed.data;

  const ip = clientIpFrom(request.headers);
  const userAgent = userAgentFrom(request.headers);

  let limit = await rateLimitAll([
    { key: rateLimitKey("login:ip", ip), rule: RATE_LIMITS.loginPerIp },
    { key: rateLimitKey("login:email-ip", `${login}|${ip}`), rule: RATE_LIMITS.loginPerEmailIp },
  ]);
  // Counted only for attempts that passed the limits above, so one blocked address cannot
  // keep filling the account-wide bucket.
  if (limit.ok) {
    limit = await rateLimit(rateLimitKey("login:email", login), RATE_LIMITS.loginPerEmail);
  }
  if (!limit.ok) {
    await audit({
      action: "auth.login_blocked",
      entityType: "User",
      metadata: { reason: "rate_limited" },
      ip,
      userAgent,
    });
    throw new LoginRateLimitedError();
  }

  const user = await db.user.findUnique({
    where: login.includes("@") ? { email: login } : { studentNo: login },
    select: {
      id: true,
      name: true,
      email: true,
      studentNo: true,
      batchText: true,
      passwordHash: true,
      status: true,
      emailVerifiedAt: true,
      approvedAt: true,
      sessionVersion: true,
      role: { select: { name: true } },
      groupMemberships: { select: { group: { select: { name: true, code: true } } } },
    },
  });

  const passwordOk = user
    ? await verifyPassword(user.passwordHash, password)
    : await verifyAgainstDummy(password);

  if (!user || !passwordOk) {
    await audit({
      actorId: user?.id ?? null,
      action: "auth.login_failed",
      entityType: "User",
      entityId: user?.id ?? null,
      metadata: { reason: "invalid_credentials" },
      ip,
      userAgent,
    });
    throw new InvalidCredentialsError();
  }

  // Only reveal account state after the password has been proven.
  if (user.status !== "ACTIVE") {
    await audit({
      actorId: user.id,
      action: "auth.login_blocked",
      entityType: "User",
      entityId: user.id,
      metadata: { reason: "suspended" },
      ip,
      userAgent,
    });
    throw new AccountSuspendedError();
  }
  if (!user.emailVerifiedAt) throw new EmailNotVerifiedError();
  if (!user.approvedAt) {
    await audit({
      actorId: user.id,
      action: "auth.login_blocked",
      entityType: "User",
      entityId: user.id,
      metadata: { reason: "pending_approval" },
      ip,
      userAgent,
    });
    throw new AccountPendingError();
  }
  if (user.role.name === "STUDENT" && user.studentNo && login.includes("@")) {
    throw new StudentIdRequiredError();
  }
  const batch = checkLoginBatch(
    {
      role: user.role.name,
      batches: user.groupMemberships.map((m) => m.group),
      batchText: user.batchText,
    },
    written,
  );
  if (batch === "join") await askToJoin(user.id, written!);
  if (batch === "required" || batch === "mismatch") {
    await audit({
      actorId: user.id,
      action: "auth.login_blocked",
      entityType: "User",
      entityId: user.id,
      metadata: { reason: `batch_${batch}` },
      ip,
      userAgent,
    });
    throw batch === "required" ? new BatchRequiredError() : new BatchMismatchError();
  }

  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit({
    actorId: user.id,
    action: "auth.login_success",
    entityType: "User",
    entityId: user.id,
    ip,
    userAgent,
  });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role.name,
    sessionVersion: user.sessionVersion,
  };
}
