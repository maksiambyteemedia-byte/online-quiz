"use server";

import { notifyAfterResponse } from "@/features/notifications/queue";
import { notifyTeacherApproved } from "@/features/notifications/notification-service";
import { randomBytes } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { issueAuthToken } from "@/features/auth/auth-tokens";
import { setSetting } from "@/features/settings/settings";
import { canChangeRole, canSetStatus, INVITE_TTL_DAYS } from "@/lib/admin/user-policy";
import {
  claimStudentNo,
  isStudentNoTaken,
  NO_DEPARTMENT,
  STUDENT_NO_TAKEN,
} from "@/features/auth/student-identity";
import { studentDetailsSchema, type StudentDetailsInput } from "@/lib/validation/auth";
import { hashPassword } from "@/lib/auth/password";
import { inviteEmail, passwordResetEmail } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import type { CurrentUser } from "@/lib/rbac/access";
import { authorizeRequest } from "@/lib/rbac/guards";
import { ROLE_LABEL, type Permission, type RoleName } from "@/lib/rbac/permissions";
import {
  failure,
  parseInput,
  rateLimitedMessage,
  success,
  type ActionResult,
} from "@/lib/server/action-result";
import { audit, type AuditAction } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { sendEmail } from "@/lib/server/email";
import { rateLimit, rateLimitKey } from "@/lib/server/rate-limit";
import { RATE_LIMITS } from "@/lib/server/rate-limit-window";
import { getRequestContext } from "@/lib/server/request-context";
import {
  createUserSchema,
  idListSchema,
  roleSchema,
  settingsSchema,
  subjectSchema,
  type CreateUserInput,
  type SettingsInput,
  type SubjectInput,
} from "@/lib/validation/admin";
import { entityIdSchema } from "@/lib/validation/grading";
import { accountActivity, countActiveAdmins } from "./queries";

type Authorized = { ok: true; user: CurrentUser } | { ok: false; result: ActionResult<never> };

async function authorizeAdmin(permission: Permission): Promise<Authorized> {
  const authz = await authorizeRequest({ permission });
  return authz.ok ? { ok: true, user: authz.user } : { ok: false, result: failure(authz.error) };
}

async function log(
  actor: CurrentUser,
  action: AuditAction,
  entityType: string,
  entityId: string | null,
  metadata?: Prisma.InputJsonValue,
) {
  const { ip, userAgent } = await getRequestContext();
  await audit({ actorId: actor.id, action, entityType, entityId, metadata, ip, userAgent });
}

const USER_NOT_FOUND = "This account no longer exists.";

// ─────────────────────────────── Users ───────────────────────────────

/**
 * Sends an invitation (account never used) or a password-reset link (account in use), both
 * through a single-use password-reset token. Using the link also confirms the email address.
 */
async function sendAccessLink(
  actor: CurrentUser,
  user: { id: string; name: string; email: string; role: RoleName },
  kind: "invite" | "reset",
): Promise<ActionResult<never> | null> {
  const limit = await rateLimit(
    rateLimitKey("admin-email", actor.id),
    RATE_LIMITS.adminEmailsPerAdmin,
  );
  if (!limit.ok) return failure(rateLimitedMessage(limit.retryAfterSeconds));
  const ttl = kind === "invite" ? INVITE_TTL_DAYS * 24 * 60 * 60 * 1000 : undefined;
  const token = await issueAuthToken(user.id, "PASSWORD_RESET", ttl);
  const url = `${getEnv().appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const content =
    kind === "invite"
      ? inviteEmail({
          name: user.name,
          role: ROLE_LABEL[user.role],
          invitedBy: actor.name,
          url,
          days: INVITE_TTL_DAYS,
        })
      : passwordResetEmail({ name: user.name, url });
  const sent = await sendEmail(user.email, content);
  if (sent.status === "FAILED") return failure(`The email could not be sent: ${sent.error}`);
  return null;
}

function studentNoTaken(): ActionResult<never> {
  return failure("Please correct the highlighted fields.", { studentNo: [STUDENT_NO_TAKEN] });
}

/** What is wrong with an ID and department for this account, or null. */
async function checkStudentDetails(
  details: { studentNo: string; departmentId: string },
  userId: string | null,
): Promise<ActionResult<never> | null> {
  const department = await db.department.findUnique({
    where: { id: details.departmentId },
    select: { id: true },
  });
  if (!department) {
    return failure("Please correct the highlighted fields.", { departmentId: [NO_DEPARTMENT] });
  }
  return (await claimStudentNo(db, details.studentNo, userId)) ? null : studentNoTaken();
}

/** Corrects a student's ID or department. */
export async function updateStudentDetailsAction(
  userId: string,
  input: StudentDetailsInput,
): Promise<ActionResult> {
  const auth = await authorizeAdmin("user:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(userId);
  if (!id.success) return failure(USER_NOT_FOUND);
  const parsed = parseInput(studentDetailsSchema, input);
  if (!parsed.ok) return parsed.result;
  const user = await db.user.findFirst({
    where: { id: id.data, role: { name: "STUDENT" } },
    select: { id: true, studentNo: true },
  });
  if (!user) return failure(USER_NOT_FOUND);
  const problem = await checkStudentDetails(parsed.data, user.id);
  if (problem) return problem;
  try {
    await db.user.update({ where: { id: user.id }, data: parsed.data });
  } catch (error) {
    if (isStudentNoTaken(error)) return studentNoTaken();
    throw error;
  }
  await log(auth.user, "user.details_change", "User", user.id, {
    from: user.studentNo,
    to: parsed.data.studentNo,
  });
  return success(null, "Saved.");
}

export async function createUserAction(
  input: CreateUserInput,
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorizeAdmin("user:manage");
  if (!auth.ok) return auth.result;
  const parsed = parseInput(createUserSchema, input);
  if (!parsed.ok) return parsed.result;
  const { name, email, role } = parsed.data;
  const student =
    parsed.data.role === "STUDENT"
      ? { studentNo: parsed.data.studentNo, departmentId: parsed.data.departmentId }
      : null;
  const problemWithStudent = student ? await checkStudentDetails(student, null) : null;
  if (problemWithStudent) return problemWithStudent;

  const roleRow = await db.role.findUnique({ where: { name: role }, select: { id: true } });
  if (!roleRow) return failure("Unknown role.");
  let userId: string;
  try {
    // Nobody knows this password; the person chooses their own through the invitation.
    const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
    const user = await db.user.create({
      data: { name, email, passwordHash, roleId: roleRow.id, ...student },
      select: { id: true },
    });
    userId = user.id;
  } catch (error) {
    if (isStudentNoTaken(error)) return studentNoTaken();
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return failure("Please correct the highlighted fields.", {
        email: ["An account with this email already exists"],
      });
    }
    throw error;
  }
  await log(auth.user, "user.create", "User", userId, { role });
  const problem = await sendAccessLink(auth.user, { id: userId, name, email, role }, "invite");
  if (problem) {
    return {
      ok: true,
      data: { id: userId },
      message: `Account created, but the invitation was not sent (${problem.ok ? "" : problem.error}). Try "Send invitation again".`,
    };
  }
  await log(auth.user, "user.invite_sent", "User", userId);
  return success({ id: userId }, `Account created. An invitation was emailed to ${email}.`);
}

/** Lets a self-registered teacher sign in. They can then use every batch. */
export async function approveTeacherAction(userId: string): Promise<ActionResult> {
  const auth = await authorizeAdmin("user:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(userId);
  if (!id.success) return failure(USER_NOT_FOUND);
  const { count } = await db.user.updateMany({
    where: { id: id.data, approvedAt: null, role: { name: "TEACHER" } },
    data: { approvedAt: new Date() },
  });
  if (count === 0) return failure("This account is not waiting for approval.");
  await log(auth.user, "user.approve", "User", id.data);
  notifyAfterResponse("teacher approved", () => notifyTeacherApproved(db, id.data));
  return success(null, "Teacher approved. They can sign in now.");
}

export async function sendUserLinkAction(userId: string): Promise<ActionResult> {
  const auth = await authorizeAdmin("user:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(userId);
  if (!id.success) return failure(USER_NOT_FOUND);
  const user = await db.user.findUnique({
    where: { id: id.data },
    select: {
      id: true,
      name: true,
      email: true,
      status: true,
      lastLoginAt: true,
      role: { select: { name: true } },
    },
  });
  if (!user) return failure(USER_NOT_FOUND);
  if (user.status !== "ACTIVE") return failure("Reactivate the account first.");
  const kind = user.lastLoginAt ? "reset" : "invite";
  const problem = await sendAccessLink(auth.user, { ...user, role: user.role.name }, kind);
  if (problem) return problem;
  await log(auth.user, "user.invite_sent", "User", user.id, { kind });
  return success(
    null,
    kind === "invite"
      ? `Invitation sent to ${user.email}.`
      : `Password reset link sent to ${user.email}.`,
  );
}

export async function changeUserRoleAction(userId: string, role: RoleName): Promise<ActionResult> {
  const auth = await authorizeAdmin("user:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(userId);
  const newRole = roleSchema.safeParse(role);
  if (!id.success || !newRole.success) return failure("Choose a valid role.");
  const user = await db.user.findUnique({
    where: { id: id.data },
    select: { id: true, status: true, approvedAt: true, role: { select: { name: true } } },
  });
  if (!user) return failure(USER_NOT_FOUND);
  const [activity, activeAdmins] = await Promise.all([
    accountActivity(user.id),
    countActiveAdmins(),
  ]);
  const verdict = canChangeRole({
    actorId: auth.user.id,
    target: { id: user.id, role: user.role.name, status: user.status, hasActivity: activity.any },
    newRole: newRole.data,
    activeAdmins,
  });
  if (!verdict.ok) return failure(verdict.reason);

  const roleRow = await db.role.findUniqueOrThrow({
    where: { name: newRole.data },
    select: { id: true },
  });
  await db.$transaction([
    // Bumping the session version signs the user out everywhere, so the new role applies now.
    db.user.update({
      where: { id: user.id },
      data: {
        roleId: roleRow.id,
        sessionVersion: { increment: 1 },
        // An admin who chooses the role has approved the account: nothing is left to wait for.
        approvedAt: user.approvedAt ?? new Date(),
      },
    }),
    ...(user.role.name === "TEACHER"
      ? [db.subjectTeacher.deleteMany({ where: { teacherId: user.id } })]
      : []),
  ]);
  await log(auth.user, "user.role_change", "User", user.id, {
    from: user.role.name,
    to: newRole.data,
    ...(user.approvedAt ? {} : { approved: true }),
  });
  return success(null, `Role changed to ${ROLE_LABEL[newRole.data]}. The user was signed out.`);
}

export async function setUserSuspendedAction(
  userId: string,
  suspend: boolean,
): Promise<ActionResult> {
  const auth = await authorizeAdmin("user:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(userId);
  if (!id.success) return failure(USER_NOT_FOUND);
  const user = await db.user.findUnique({
    where: { id: id.data },
    select: { id: true, status: true, role: { select: { name: true } } },
  });
  if (!user) return failure(USER_NOT_FOUND);
  const verdict = canSetStatus({
    actorId: auth.user.id,
    target: { id: user.id, role: user.role.name, status: user.status, hasActivity: false },
    suspend: Boolean(suspend),
    activeAdmins: await countActiveAdmins(),
  });
  if (!verdict.ok) return failure(verdict.reason);
  await db.user.update({
    where: { id: user.id },
    data: { status: suspend ? "SUSPENDED" : "ACTIVE", sessionVersion: { increment: 1 } },
  });
  await log(auth.user, suspend ? "user.suspend" : "user.reactivate", "User", user.id);
  return success(
    null,
    suspend ? "Account suspended and signed out everywhere." : "Account reactivated.",
  );
}

export async function setTeacherSubjectsAction(
  userId: string,
  subjectIds: string[],
): Promise<ActionResult> {
  const auth = await authorizeAdmin("subject:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(userId);
  const ids = idListSchema.safeParse(subjectIds);
  if (!id.success || !ids.success) return failure("Invalid selection.");
  const user = await db.user.findUnique({
    where: { id: id.data },
    select: { id: true, role: { select: { name: true } } },
  });
  if (!user) return failure(USER_NOT_FOUND);
  if (user.role.name !== "TEACHER") return failure("Only teachers teach courses.");
  const subjects = await db.subject.findMany({
    where: { id: { in: ids.data } },
    select: { id: true },
  });
  await db.$transaction([
    db.subjectTeacher.deleteMany({
      where: { teacherId: user.id, subjectId: { notIn: subjects.map((s) => s.id) } },
    }),
    db.subjectTeacher.createMany({
      data: subjects.map((s) => ({ subjectId: s.id, teacherId: user.id })),
      skipDuplicates: true,
    }),
  ]);
  await log(auth.user, "user.subjects_change", "User", user.id, {
    subjects: subjects.map((s) => s.id),
  });
  return success(null, "Courses saved.");
}

// ────────────────────────────── Subjects ──────────────────────────────

function duplicateSubjectCode(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
    ? failure("Please correct the highlighted fields.", {
        code: ["Another course already uses this code"],
      })
    : null;
}

export async function createSubjectAction(
  input: SubjectInput,
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorizeAdmin("subject:manage");
  if (!auth.ok) return auth.result;
  const parsed = parseInput(subjectSchema, input);
  if (!parsed.ok) return parsed.result;
  try {
    const subject = await db.subject.create({
      data: {
        code: parsed.data.code,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        classTestPercent: parsed.data.classTestPercent,
      },
      select: { id: true },
    });
    await log(auth.user, "subject.create", "Subject", subject.id, { code: parsed.data.code });
    return success({ id: subject.id }, "Course created.");
  } catch (error) {
    const dup = duplicateSubjectCode(error);
    if (dup) return dup;
    throw error;
  }
}

export async function updateSubjectAction(
  subjectId: string,
  input: SubjectInput,
): Promise<ActionResult> {
  const auth = await authorizeAdmin("subject:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(subjectId);
  if (!id.success) return failure("Unknown course.");
  const parsed = parseInput(subjectSchema, input);
  if (!parsed.ok) return parsed.result;
  try {
    const { count } = await db.subject.updateMany({
      where: { id: id.data },
      data: {
        code: parsed.data.code,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        classTestPercent: parsed.data.classTestPercent,
      },
    });
    if (count === 0) return failure("Unknown course.");
  } catch (error) {
    const dup = duplicateSubjectCode(error);
    if (dup) return dup;
    throw error;
  }
  await log(auth.user, "subject.update", "Subject", id.data, { code: parsed.data.code });
  return success(null, "Course saved.");
}

export async function setSubjectArchivedAction(
  subjectId: string,
  archived: boolean,
): Promise<ActionResult> {
  const auth = await authorizeAdmin("subject:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(subjectId);
  if (!id.success) return failure("Unknown course.");
  const { count } = await db.subject.updateMany({
    where: { id: id.data },
    data: { archived: Boolean(archived) },
  });
  if (count === 0) return failure("Unknown course.");
  await log(auth.user, "subject.update", "Subject", id.data, { archived: Boolean(archived) });
  return success(
    null,
    archived ? "Course archived. Existing exams and results are kept." : "Course restored.",
  );
}

export async function setSubjectTeachersAction(
  subjectId: string,
  teacherIds: string[],
): Promise<ActionResult> {
  const auth = await authorizeAdmin("subject:manage");
  if (!auth.ok) return auth.result;
  const id = entityIdSchema.safeParse(subjectId);
  const ids = idListSchema.safeParse(teacherIds);
  if (!id.success || !ids.success) return failure("Invalid selection.");
  const subject = await db.subject.findUnique({ where: { id: id.data }, select: { id: true } });
  if (!subject) return failure("Unknown course.");
  const teachers = await db.user.findMany({
    where: { id: { in: ids.data }, role: { name: "TEACHER" } },
    select: { id: true },
  });
  await db.$transaction([
    db.subjectTeacher.deleteMany({
      where: { subjectId: subject.id, teacherId: { notIn: teachers.map((t) => t.id) } },
    }),
    db.subjectTeacher.createMany({
      data: teachers.map((t) => ({ subjectId: subject.id, teacherId: t.id })),
      skipDuplicates: true,
    }),
  ]);
  await log(auth.user, "subject.teachers_change", "Subject", subject.id, {
    teachers: teachers.map((t) => t.id),
  });
  return success(null, "Teachers saved.");
}

// ────────────────────────────── Settings ──────────────────────────────

export async function updateSettingsAction(input: SettingsInput): Promise<ActionResult> {
  const auth = await authorizeAdmin("settings:manage");
  if (!auth.ok) return auth.result;
  const parsed = parseInput(settingsSchema, input);
  if (!parsed.ok) return parsed.result;
  const { selfRegistration, timezone, emailEnabled } = parsed.data;
  await setSetting("auth.selfRegistration", selfRegistration, auth.user.id);
  await setSetting("app.timezone", timezone, auth.user.id);
  await setSetting("email.enabled", emailEnabled, auth.user.id);
  await log(auth.user, "settings.update", "SystemSetting", null, {
    selfRegistration,
    timezone,
    emailEnabled,
  });
  return success(null, "Settings saved.");
}
