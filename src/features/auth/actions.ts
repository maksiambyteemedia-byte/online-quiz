"use server";

import { CredentialsSignin, AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { signIn, signOut } from "@/lib/auth/auth";
import { loginErrorMessage } from "@/lib/auth/errors";
import { hashToken, tokenState } from "@/lib/auth/tokens";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { accountExistsEmail, passwordResetEmail, verificationEmail } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import { safeCallbackPath } from "@/lib/rbac/access";
import { authorizeRequest, getCurrentUser } from "@/lib/rbac/guards";
import { ROLE_HOME, requiredRoleForPath, type RoleName } from "@/lib/rbac/permissions";
import {
  notifyBatchRequest,
  notifyStudentOfOpenExams,
  notifyTeacherSignedUp,
} from "@/features/notifications/notification-service";
import { notifyAfterResponse } from "@/features/notifications/queue";
import {
  failure,
  parseInput,
  rateLimitedMessage,
  success,
  type ActionResult,
} from "@/lib/server/action-result";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { sendEmail, type SendEmailResult } from "@/lib/server/email";
import { rateLimit, rateLimitAll, rateLimitKey } from "@/lib/server/rate-limit";
import { RATE_LIMITS } from "@/lib/server/rate-limit-window";
import { getRequestContext } from "@/lib/server/request-context";
import {
  changePasswordSchema,
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  studentDetailsSchema,
  tokenSchema,
  type ChangePasswordInput,
  type EmailOnlyInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type StudentDetailsInput,
} from "@/lib/validation/auth";
import { getSetting } from "@/features/settings/settings";
import { consumeAuthToken, issueAuthToken } from "./auth-tokens";
import {
  batchFor,
  claimStudentNo,
  isStudentNoTaken,
  NO_DEPARTMENT,
  STUDENT_NO_TAKEN,
} from "./student-identity";

const REGISTER_MESSAGE =
  "Almost done! We've sent a confirmation link to your email. Open it to activate your account. Not in your inbox? Look in Spam and choose “Not spam”.";
const EMAIL_LINK_MESSAGE =
  "If an account exists for that email, we've sent a link to it. Check your inbox (and spam folder).";
const WAITS_FOR_APPROVAL =
  "An administrator must approve your teacher account before you can sign in. You will get an email when that is done.";

const TOKEN_ERRORS: Record<"invalid" | "used" | "expired", string> = {
  invalid: "This link is invalid. Request a new one.",
  used: "This link has already been used.",
  expired: "This link has expired. Request a new one.",
};

function verificationUrl(token: string): string {
  return `${getEnv().appUrl}/verify-email?token=${encodeURIComponent(token)}`;
}

function resetUrl(token: string): string {
  return `${getEnv().appUrl}/reset-password?token=${encodeURIComponent(token)}`;
}

/** Post-login destination: the requested page if it belongs to the user's area, else their home. */
function destinationFor(role: RoleName, callbackUrl: string | undefined): string {
  const path = safeCallbackPath(callbackUrl);
  if (!path) return ROLE_HOME[role];
  const pathname = path.split("?")[0] ?? path;
  if (["/", "/login", "/register"].includes(pathname)) return ROLE_HOME[role];
  const required = requiredRoleForPath(pathname);
  return required === null || required === role ? path : ROLE_HOME[role];
}

// ─────────────────────────────── Register ───────────────────────────────

export async function registerAction(input: RegisterInput): Promise<ActionResult> {
  const { ip, userAgent } = await getRequestContext();

  if (!(await getSetting("auth.selfRegistration"))) {
    return failure("Self-registration is turned off. Ask your administrator for an account.");
  }

  // Validated first, so mistakes in the form do not use up the limit.
  const parsed = parseInput(registerSchema, input);
  if (!parsed.ok) return parsed.result;
  const { name, email, password, role } = parsed.data;
  const student = parsed.data.role === "STUDENT" ? parsed.data : null;

  const limit = await rateLimitAll([
    { key: rateLimitKey("register:ip", ip), rule: RATE_LIMITS.registerPerIp },
    { key: rateLimitKey("register:email", email), rule: RATE_LIMITS.registerPerEmail },
  ]);
  if (!limit.ok) return failure(rateLimitedMessage(limit.retryAfterSeconds));

  if (
    student &&
    !(await db.department.findUnique({
      where: { id: student.departmentId },
      select: { id: true },
    }))
  ) {
    return failure("Please correct the highlighted fields.", { departmentId: [NO_DEPARTMENT] });
  }

  // Hash before the existence check so both branches take the same time.
  const passwordHash = await hashPassword(password);
  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true, emailVerifiedAt: true },
  });

  const taken = () =>
    failure("Please correct the highlighted fields.", { studentNo: [STUDENT_NO_TAKEN] });
  if (student && !(await claimStudentNo(db, student.studentNo, existing?.id ?? null)))
    return taken();

  if (existing) {
    // Same response as a fresh sign-up, so the form cannot be used to discover accounts.
    if (existing.emailVerifiedAt) {
      const sent = await sendEmail(
        email,
        accountExistsEmail({
          name: existing.name,
          loginUrl: `${getEnv().appUrl}/login`,
          resetUrl: `${getEnv().appUrl}/forgot-password`,
        }),
      );
      return registerReply(sent);
    }
    const token = await issueAuthToken(existing.id, "EMAIL_VERIFICATION");
    return registerReply(
      await sendEmail(
        email,
        verificationEmail({ name: existing.name, url: verificationUrl(token) }),
      ),
    );
  }

  // An administrator decides when the words do not clearly mean one batch.
  const group = student ? await batchFor(db, student.batch) : null;

  const roleRow = await db.role.findUniqueOrThrow({ where: { name: role } });
  let userId: string;
  try {
    const user = await db.user.create({
      data: {
        name,
        email,
        passwordHash,
        roleId: roleRow.id,
        // A teacher cannot sign in until an admin approves (the admin is told after verification).
        ...(role === "TEACHER" ? { approvedAt: null } : {}),
        ...(student
          ? {
              studentNo: student.studentNo,
              departmentId: student.departmentId,
              batchText: student.batch,
            }
          : {}),
        ...(group ? { groupMemberships: { create: { groupId: group.id, approvedAt: null } } } : {}),
      },
      select: { id: true },
    });
    userId = user.id;
  } catch (error) {
    if (isStudentNoTaken(error)) return taken();
    // Two simultaneous sign-ups with one email: the unique index wins, answer generically.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return success(null, REGISTER_MESSAGE);
    }
    throw error;
  }

  const token = await issueAuthToken(userId, "EMAIL_VERIFICATION");
  const sent = await sendEmail(email, verificationEmail({ name, url: verificationUrl(token) }));
  await audit({
    actorId: userId,
    action: "auth.register",
    entityType: "User",
    entityId: userId,
    metadata: { role },
    ip,
    userAgent,
  });
  return registerReply(sent);
}

/**
 * Never says "sent" when it was not. The words are the same for a new and an existing account.
 * Signing up again sends a new link, because the account is still unconfirmed.
 */
function registerReply(sent: SendEmailResult): ActionResult {
  return sent.status === "FAILED"
    ? failure("We could not send the confirmation email. Wait a few minutes, then sign up again.")
    : success(null, REGISTER_MESSAGE);
}

// ──────────────────────────────── Login ────────────────────────────────

export async function loginAction(input: LoginInput): Promise<ActionResult> {
  const parsed = parseInput(loginSchema, input);
  if (!parsed.ok) return parsed.result;
  const { login, password, batch, callbackUrl } = parsed.data;

  try {
    // Rate limiting, password and batch checks and auditing happen inside authorizeCredentials.
    // Auth.js form-encodes this object, so an absent batch must not be sent as "undefined".
    await signIn("credentials", {
      login,
      password,
      ...(batch ? { batch } : {}),
      redirect: false,
    });
  } catch (error) {
    if (error instanceof CredentialsSignin) {
      return { ok: false, error: loginErrorMessage(error.code), code: error.code };
    }
    if (error instanceof AuthError) {
      console.error("[auth] sign-in failed", error);
      return failure("Something went wrong while signing in. Please try again.");
    }
    throw error;
  }

  const user = await db.user.findUnique({
    where: login.includes("@") ? { email: login } : { studentNo: login },
    select: { role: { select: { name: true } } },
  });
  redirect(destinationFor(user?.role.name ?? "STUDENT", callbackUrl));
}

/** Students whose account is older than the student ID give it once; later only an admin changes it. */
export async function saveStudentDetailsAction(input: StudentDetailsInput): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (user?.role !== "STUDENT") return failure("Sign in as a student first.");
  const parsed = parseInput(studentDetailsSchema, input);
  if (!parsed.ok) return parsed.result;
  const { studentNo, departmentId } = parsed.data;
  const current = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { studentNo: true },
  });
  if (current.studentNo && current.studentNo !== studentNo) {
    return failure("Only an administrator can change your student ID.");
  }
  if (!(await db.department.findUnique({ where: { id: departmentId }, select: { id: true } }))) {
    return failure("Please correct the highlighted fields.", { departmentId: [NO_DEPARTMENT] });
  }
  const taken = failure("Please correct the highlighted fields.", {
    studentNo: [STUDENT_NO_TAKEN],
  });
  if (!(await claimStudentNo(db, studentNo, user.id))) return taken;
  try {
    await db.user.update({ where: { id: user.id }, data: { studentNo, departmentId } });
  } catch (error) {
    if (isStudentNoTaken(error)) return taken;
    throw error;
  }
  const { ip, userAgent } = await getRequestContext();
  await audit({
    actorId: user.id,
    action: "user.details_change",
    entityType: "User",
    entityId: user.id,
    metadata: { studentNo },
    ip,
    userAgent,
  });
  return success(null, "Saved. From now on, sign in with your student ID.");
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) {
    const { ip, userAgent } = await getRequestContext();
    await audit({
      actorId: user.id,
      action: "auth.logout",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });
  }
  await signOut({ redirectTo: "/login" });
}

// ─────────────────────────── Email verification ───────────────────────────

/**
 * What follows once an email address is confirmed, by its own link or by a password reset. Returns
 * whether this is a teacher who still has to wait for an admin.
 */
async function afterEmailConfirmed(userId: string): Promise<{ waitsForApproval: boolean }> {
  // Tell the admins who is waiting for them (each is a no-op for anyone else).
  notifyAfterResponse("batch request", () => notifyBatchRequest(db, userId));
  notifyAfterResponse("teacher signed up", () => notifyTeacherSignedUp(db, userId));
  // A student whose batch was invited before they confirmed gets those exams now.
  notifyAfterResponse("open exams for a new student", (now) =>
    notifyStudentOfOpenExams(db, userId, now),
  );
  const waiting = await db.user.count({
    where: { id: userId, role: { name: "TEACHER" }, approvedAt: null },
  });
  return { waitsForApproval: waiting > 0 };
}

export async function verifyEmailAction(rawToken: string, password: string): Promise<ActionResult> {
  const { ip, userAgent } = await getRequestContext();
  const limit = await rateLimit(rateLimitKey("token:ip", ip), RATE_LIMITS.tokenConsumePerIp);
  if (!limit.ok) return failure(rateLimitedMessage(limit.retryAfterSeconds));

  const token = tokenSchema.safeParse(rawToken);
  if (!token.success) return failure(TOKEN_ERRORS.invalid);
  const perToken = await rateLimit(
    rateLimitKey("verify:token", hashToken(token.data)),
    RATE_LIMITS.verifyPerToken,
  );
  if (!perToken.ok) return failure(rateLimitedMessage(perToken.retryAfterSeconds));

  // The link proves ownership of the inbox; the password proves that the person confirming is
  // the one who created the account. Checked before the token is used up.
  if (typeof password !== "string" || !password || password.length > 128) {
    return failure("Enter the password you chose when you signed up.");
  }
  const record = await db.authToken.findUnique({
    where: { tokenHash: hashToken(token.data) },
    select: { type: true, usedAt: true, expiresAt: true, user: { select: { passwordHash: true } } },
  });
  if (
    record?.type === "EMAIL_VERIFICATION" &&
    tokenState(record, new Date()) === "valid" &&
    !(await verifyPassword(record.user.passwordHash, password))
  ) {
    return failure(
      "That password does not match this account. If you did not create it, or forgot it, use “Forgot password” on the sign-in page to set a new one.",
    );
  }

  const result = await db.$transaction(async (tx) => {
    const consumed = await consumeAuthToken(tx, token.data, "EMAIL_VERIFICATION");
    if (consumed.ok) {
      await tx.user.update({
        where: { id: consumed.userId },
        data: { emailVerifiedAt: new Date() },
      });
    }
    return consumed;
  });

  if (!result.ok) {
    return failure(
      result.reason === "used"
        ? "This link has already been used. If your email is confirmed, just sign in."
        : TOKEN_ERRORS[result.reason],
    );
  }
  await audit({
    actorId: result.userId,
    action: "auth.email_verified",
    entityType: "User",
    entityId: result.userId,
    ip,
    userAgent,
  });
  const { waitsForApproval } = await afterEmailConfirmed(result.userId);
  return success(
    null,
    waitsForApproval
      ? `Your email is confirmed. ${WAITS_FOR_APPROVAL}`
      : "Your email is confirmed. You can sign in now.",
  );
}

export async function resendVerificationAction(input: EmailOnlyInput): Promise<ActionResult> {
  const { ip } = await getRequestContext();
  const parsed = parseInput(emailOnlySchema, input);
  if (!parsed.ok) return parsed.result;
  const { email } = parsed.data;

  const limit = await rateLimitAll([
    { key: rateLimitKey("email-link:ip", ip), rule: RATE_LIMITS.emailLinkPerIp },
    { key: rateLimitKey("email-link:email", email), rule: RATE_LIMITS.emailLinkPerEmail },
  ]);
  if (!limit.ok) return failure(rateLimitedMessage(limit.retryAfterSeconds));

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true, emailVerifiedAt: true, status: true },
  });
  if (user && !user.emailVerifiedAt && user.status === "ACTIVE") {
    const token = await issueAuthToken(user.id, "EMAIL_VERIFICATION");
    await sendEmail(email, verificationEmail({ name: user.name, url: verificationUrl(token) }));
  }
  return success(null, EMAIL_LINK_MESSAGE);
}

// ───────────────────────────── Password reset ─────────────────────────────

export async function requestPasswordResetAction(input: EmailOnlyInput): Promise<ActionResult> {
  const { ip, userAgent } = await getRequestContext();
  const parsed = parseInput(emailOnlySchema, input);
  if (!parsed.ok) return parsed.result;
  const { email } = parsed.data;

  const limit = await rateLimitAll([
    { key: rateLimitKey("email-link:ip", ip), rule: RATE_LIMITS.emailLinkPerIp },
    { key: rateLimitKey("email-link:email", email), rule: RATE_LIMITS.emailLinkPerEmail },
  ]);
  if (!limit.ok) return failure(rateLimitedMessage(limit.retryAfterSeconds));

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true, status: true },
  });
  if (user && user.status === "ACTIVE") {
    const token = await issueAuthToken(user.id, "PASSWORD_RESET");
    await sendEmail(email, passwordResetEmail({ name: user.name, url: resetUrl(token) }));
    await audit({
      actorId: user.id,
      action: "auth.password_reset_requested",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });
  }
  return success(null, EMAIL_LINK_MESSAGE);
}

export async function resetPasswordAction(input: ResetPasswordInput): Promise<ActionResult> {
  const { ip, userAgent } = await getRequestContext();
  const limit = await rateLimit(rateLimitKey("token:ip", ip), RATE_LIMITS.tokenConsumePerIp);
  if (!limit.ok) return failure(rateLimitedMessage(limit.retryAfterSeconds));

  const parsed = parseInput(resetPasswordSchema, input);
  if (!parsed.ok) return parsed.result;
  const passwordHash = await hashPassword(parsed.data.password);

  const result = await db.$transaction(async (tx) => {
    const consumed = await consumeAuthToken(tx, parsed.data.token, "PASSWORD_RESET");
    if (!consumed.ok) return consumed;
    const user = await tx.user.findUnique({
      where: { id: consumed.userId },
      select: { emailVerifiedAt: true },
    });
    await tx.user.update({
      where: { id: consumed.userId },
      data: {
        passwordHash,
        // Signs the user out on every device.
        sessionVersion: { increment: 1 },
        // Receiving the reset email proves ownership of the inbox.
        emailVerifiedAt: user?.emailVerifiedAt ?? new Date(),
      },
    });
    // Any other outstanding reset links are now pointless.
    await tx.authToken.deleteMany({
      where: { userId: consumed.userId, type: "PASSWORD_RESET", usedAt: null },
    });
    return { ...consumed, confirmedNow: !user?.emailVerifiedAt };
  });

  if (!result.ok) return failure(TOKEN_ERRORS[result.reason]);
  await audit({
    actorId: result.userId,
    action: "auth.password_reset",
    entityType: "User",
    entityId: result.userId,
    ip,
    userAgent,
  });
  const confirmed = result.confirmedNow ? await afterEmailConfirmed(result.userId) : null;
  return success(
    null,
    confirmed?.waitsForApproval
      ? `Your password has been changed. ${WAITS_FOR_APPROVAL}`
      : "Your password has been changed. Sign in with your new password.",
  );
}

// ──────────────────────────── Change password ────────────────────────────

export async function changePasswordAction(input: ChangePasswordInput): Promise<ActionResult> {
  const authz = await authorizeRequest({ permission: "profile:manage" });
  if (!authz.ok) return failure(authz.error);
  const { user } = authz;
  const { ip, userAgent } = await getRequestContext();

  const limit = await rateLimit(
    rateLimitKey("change-password:user", user.id),
    RATE_LIMITS.changePasswordPerUser,
  );
  if (!limit.ok) return failure(rateLimitedMessage(limit.retryAfterSeconds));

  const parsed = parseInput(changePasswordSchema, input);
  if (!parsed.ok) return parsed.result;

  const record = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!(await verifyPassword(record.passwordHash, parsed.data.currentPassword))) {
    return failure("Please correct the highlighted fields.", {
      currentPassword: ["Your current password is incorrect"],
    });
  }

  await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(parsed.data.newPassword),
      sessionVersion: { increment: 1 },
    },
  });
  await audit({
    actorId: user.id,
    action: "auth.password_changed",
    entityType: "User",
    entityId: user.id,
    ip,
    userAgent,
  });

  await signOut({ redirect: false });
  redirect("/login?reason=password_changed");
}
