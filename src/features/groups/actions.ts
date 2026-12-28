"use server";

import { Prisma } from "@/generated/prisma/client";
import {
  notifyExamAssigned,
  notifyStudentOfOpenExams,
} from "@/features/notifications/notification-service";
import { notifyAfterResponse } from "@/features/notifications/queue";
import { planCourseChange } from "@/lib/groups/courses";
import { parseEmailList } from "@/lib/groups/emails";
import { waitingStudentWhere } from "@/lib/groups/waiting";
import type { CurrentUser } from "@/lib/rbac/access";
import { authorizeRequest } from "@/lib/rbac/guards";
import { failure, parseInput, success, type ActionResult } from "@/lib/server/action-result";
import { audit, type AuditAction } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { getRequestContext } from "@/lib/server/request-context";
import {
  deleteGroupSchema,
  groupInputSchema,
  moveStudentSchema,
  type GroupInput,
} from "@/lib/validation/group";
import { deleteBatch } from "./delete-batch";
import { moveStudent } from "./move-student";

const NOT_FOUND = "This batch no longer exists or you do not manage it.";

/** Teachers change the batches they created (they can open every batch); admins change them all. */
async function authorizeTeacher(): Promise<
  { ok: true; user: CurrentUser } | { ok: false; result: ActionResult<never> }
> {
  const authz = await authorizeRequest({ permission: "group:manage" });
  if (!authz.ok) return { ok: false, result: failure(authz.error) };
  return { ok: true, user: authz.user };
}

function manageable(user: CurrentUser, groupId: string) {
  return user.role === "ADMIN" ? { id: groupId } : { id: groupId, createdById: user.id };
}

async function log(
  user: CurrentUser,
  action: AuditAction,
  groupId: string,
  metadata?: Prisma.InputJsonValue,
) {
  const { ip, userAgent } = await getRequestContext();
  await audit({
    actorId: user.id,
    action,
    entityType: "Group",
    entityId: groupId,
    metadata,
    ip,
    userAgent,
  });
}

/** Checks the chosen courses against what this user may choose, and says what to change. */
async function planCourses(user: CurrentUser, selected: string[], groupId?: string) {
  const [editable, current] = await Promise.all([
    db.subject.findMany({
      where: {
        archived: false,
        ...(user.role === "ADMIN" ? {} : { teachers: { some: { teacherId: user.id } } }),
      },
      select: { id: true },
    }),
    groupId
      ? db.groupSubject.findMany({ where: { groupId }, select: { subjectId: true } })
      : Promise.resolve([]),
  ]);
  const plan = planCourseChange({
    current: current.map((c) => c.subjectId),
    editable: editable.map((s) => s.id),
    selected,
  });
  if (plan.unknown.length === 0) return { ok: true as const, plan };
  return {
    ok: false as const,
    result: failure("Please correct the highlighted fields.", {
      subjectIds: ["A chosen course is no longer available to you. Reload the page and try again."],
    }),
  };
}

function duplicateCode(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
    ? failure("Please correct the highlighted fields.", {
        code: ["Another batch already uses this code"],
      })
    : null;
}

export async function createGroupAction(input: GroupInput): Promise<ActionResult<{ id: string }>> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  const parsed = parseInput(groupInputSchema, input);
  if (!parsed.ok) return parsed.result;
  const courses = await planCourses(auth.user, parsed.data.subjectIds);
  if (!courses.ok) return courses.result;
  try {
    const group = await db.group.create({
      data: {
        name: parsed.data.name,
        code: parsed.data.code,
        description: parsed.data.description ?? null,
        subjects: { create: courses.plan.add.map((subjectId) => ({ subjectId })) },
        createdById: auth.user.id,
      },
      select: { id: true },
    });
    await log(auth.user, "group.create", group.id, { code: parsed.data.code });
    return success({ id: group.id }, "Batch created. Now add students.");
  } catch (error) {
    const dup = duplicateCode(error);
    if (dup) return dup;
    throw error;
  }
}

export async function updateGroupAction(groupId: string, input: GroupInput): Promise<ActionResult> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  const parsed = parseInput(groupInputSchema, input);
  if (!parsed.ok) return parsed.result;
  const group = await db.group.findFirst({
    where: manageable(auth.user, groupId),
    select: { id: true },
  });
  if (!group) return failure(NOT_FOUND);
  const courses = await planCourses(auth.user, parsed.data.subjectIds, groupId);
  if (!courses.ok) return courses.result;
  const { add, remove } = courses.plan;
  try {
    await db.group.update({
      where: { id: groupId },
      data: {
        name: parsed.data.name,
        code: parsed.data.code,
        description: parsed.data.description ?? null,
        subjects: {
          deleteMany: { subjectId: { in: remove } },
          createMany: { data: add.map((subjectId) => ({ subjectId })), skipDuplicates: true },
        },
      },
    });
  } catch (error) {
    const dup = duplicateCode(error);
    if (dup) return dup;
    throw error;
  }
  await log(auth.user, "group.update", groupId, { coursesAdded: add, coursesRemoved: remove });
  return success(null, "Batch saved.");
}

/** Admins delete any batch (see `deleteBatch`); teachers only their own that no exam uses. */
export async function deleteGroupAction(
  groupId: string,
  targetId: string | null = null,
): Promise<ActionResult> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  const ids = deleteGroupSchema.safeParse({ groupId, targetId });
  if (!ids.success) return failure(NOT_FOUND);
  const isAdmin = auth.user.role === "ADMIN";
  const group = await db.group.findFirst({
    where: manageable(auth.user, ids.data.groupId),
    select: { _count: { select: { assignments: true } } },
  });
  if (!group) return failure(NOT_FOUND);
  if (!isAdmin && group._count.assignments > 0) {
    return failure("This batch is invited to exams. Ask an administrator to delete it.");
  }
  const target = isAdmin ? ids.data.targetId : null;
  const outcome = await deleteBatch(db, { groupId: ids.data.groupId, targetId: target });
  if (outcome.status === "NOT_FOUND") return failure(NOT_FOUND);
  if (outcome.status === "NO_TARGET") return failure(MOVE_PROBLEMS.NO_TARGET);
  await log(auth.user, "group.delete", ids.data.groupId, {
    code: outcome.code,
    students: outcome.students,
    ...(target ? { movedTo: target } : {}),
  });
  if (target) notifyBatchOfOpenExams(target);
  return success(
    null,
    outcome.targetName && outcome.students > 0
      ? `${outcome.name} deleted. ${outcome.students} student${outcome.students === 1 ? " is" : "s are"} now in ${outcome.targetName}.`
      : `${outcome.name} deleted.`,
  );
}

/** New members get the batch's open exams like everyone else. */
function notifyBatchOfOpenExams(groupId: string) {
  notifyAfterResponse("exam assigned", async (now) => {
    const exams = await db.exam.findMany({
      where: { status: "PUBLISHED", endsAt: { gt: now }, assignments: { some: { groupId } } },
      select: { id: true },
    });
    const ids: string[] = [];
    for (const exam of exams) ids.push(...(await notifyExamAssigned(db, exam.id, now)));
    return ids;
  });
}

export async function addGroupMembersAction(
  groupId: string,
  emailsText: string,
): Promise<ActionResult<{ added: number; notFound: string[]; invalid: string[] }>> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  const group = await db.group.findFirst({
    where: manageable(auth.user, groupId),
    select: { id: true },
  });
  if (!group) return failure(NOT_FOUND);

  const { emails, invalid } = parseEmailList(emailsText, 300);
  if (emails.length === 0) {
    return failure(
      invalid.length
        ? `Not valid email addresses: ${invalid.join(", ")}`
        : "Enter at least one email.",
    );
  }
  const students = await db.user.findMany({
    where: { email: { in: emails }, role: { name: "STUDENT" } },
    select: { id: true, email: true },
  });
  const found = new Set(students.map((s) => s.email));
  const notFound = emails.filter((e) => !found.has(e));
  // An admin naming a waiting student approves them; a teacher cannot.
  const approved =
    auth.user.role === "ADMIN"
      ? await approve(
          groupId,
          students.map((s) => s.id),
        )
      : 0;
  const created = await db.groupMember.createMany({
    data: students.map((s) => ({ groupId, studentId: s.id })),
    skipDuplicates: true,
  });
  const count = created.count + approved;
  if (count > 0) {
    await log(auth.user, "group.members_add", groupId, { added: count });
    notifyBatchOfOpenExams(groupId);
  }
  const parts = [`Added ${count} student${count === 1 ? "" : "s"}.`];
  if (students.length > count) parts.push(`${students.length - count} already in the batch.`);
  if (notFound.length) parts.push(`No student account for: ${notFound.join(", ")}.`);
  if (invalid.length) parts.push(`Not valid email addresses (skipped): ${invalid.join(", ")}.`);
  return success({ added: count, notFound, invalid }, parts.join(" "));
}

/** Lets waiting members in and returns how many there were. */
async function approve(groupId: string, studentIds: string[]): Promise<number> {
  const { count } = await db.groupMember.updateMany({
    where: { groupId, studentId: { in: studentIds }, approvedAt: null },
    data: { approvedAt: new Date() },
  });
  return count;
}

/** Admin only: approves one waiting student, or everyone waiting for this batch. */
export async function approveGroupMembersAction(
  groupId: string,
  studentId?: string,
): Promise<ActionResult> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  if (auth.user.role !== "ADMIN") return failure("Only an administrator can approve students.");
  const waiting = await db.groupMember.findMany({
    where: { groupId, approvedAt: null, ...(studentId ? { studentId } : {}) },
    select: { studentId: true },
  });
  const ids = waiting.map((w) => w.studentId);
  const count = await approve(groupId, ids);
  if (count === 0) return failure("Nobody is waiting for approval.");
  await log(auth.user, "group.members_approve", groupId, { approved: count });
  notifyAfterResponse("batch approved", async (now) => {
    const created: string[] = [];
    for (const id of ids) created.push(...(await notifyStudentOfOpenExams(db, id, now)));
    return created;
  });
  return success(null, `Approved ${count} student${count === 1 ? "" : "s"}.`);
}

/** Admin only: the student is genuine, and belongs to this batch (which may not be what they wrote). */
export async function approveStudentAction(
  studentId: string,
  groupId: string,
): Promise<ActionResult> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  if (auth.user.role !== "ADMIN") return failure("Only an administrator can approve students.");
  const [student, group] = await Promise.all([
    db.user.findFirst({
      where: { id: String(studentId), ...waitingStudentWhere() },
      select: { id: true, name: true },
    }),
    db.group.findUnique({ where: { id: String(groupId) }, select: { id: true, name: true } }),
  ]);
  if (!student) return failure("This student is no longer waiting. Reload the page.");
  if (!group) return failure("Choose a batch.");
  const approvedAt = new Date();
  await db.$transaction([
    db.groupMember.deleteMany({
      where: { studentId: student.id, approvedAt: null, groupId: { not: group.id } },
    }),
    db.groupMember.upsert({
      where: { groupId_studentId: { groupId: group.id, studentId: student.id } },
      create: { groupId: group.id, studentId: student.id, approvedAt },
      update: { approvedAt },
    }),
  ]);
  await log(auth.user, "group.members_approve", group.id, { approved: 1, studentId: student.id });
  notifyAfterResponse("batch approved", (now) => notifyStudentOfOpenExams(db, student.id, now));
  return success(null, `${student.name} is approved for ${group.name}.`);
}

/**
 * Admin only: a fake sign-up. The account is suspended, never deleted, and gives up its student ID
 * so that the real student can sign up with it.
 */
export async function rejectStudentAction(studentId: string): Promise<ActionResult> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  if (auth.user.role !== "ADMIN") return failure("Only an administrator can reject students.");
  const student = await db.user.findFirst({
    where: {
      id: String(studentId),
      AND: [waitingStudentWhere(), { groupMemberships: { none: { approvedAt: { not: null } } } }],
    },
    select: { id: true, name: true, studentNo: true },
  });
  if (!student) {
    return failure("This student is not waiting, or is already approved for a batch.");
  }
  await db.$transaction([
    db.groupMember.deleteMany({ where: { studentId: student.id, approvedAt: null } }),
    db.user.update({
      where: { id: student.id },
      data: { status: "SUSPENDED", studentNo: null, sessionVersion: { increment: 1 } },
    }),
  ]);
  const { ip, userAgent } = await getRequestContext();
  await audit({
    actorId: auth.user.id,
    action: "user.reject",
    entityType: "User",
    entityId: student.id,
    metadata: { studentNo: student.studentNo },
    ip,
    userAgent,
  });
  return success(null, `${student.name} is rejected and cannot sign in.`);
}

export async function removeGroupMemberAction(
  groupId: string,
  studentId: string,
): Promise<ActionResult> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  const group = await db.group.findFirst({
    where: manageable(auth.user, groupId),
    select: { id: true },
  });
  if (!group) return failure(NOT_FOUND);
  await db.groupMember.deleteMany({ where: { groupId, studentId } });
  // Decided: without a batch they are asked again at their next sign-in, not listed as waiting.
  await db.user.updateMany({
    where: { id: studentId, groupMemberships: { none: {} } },
    data: { batchText: null },
  });
  await log(auth.user, "group.members_remove", groupId, { studentId });
  return success(null, "Student removed from the batch.");
}

const MOVE_PROBLEMS = {
  NOT_MEMBER: "This student is no longer in this batch. Reload the page.",
  NO_TARGET: "The new batch no longer exists. Reload the page.",
  SAME: "Choose a different batch.",
  IN_EXAM: "This student is taking an exam of this batch right now. Move them when it is finished.",
} as const;

/** Admin only: corrects a student's batch. */
export async function moveStudentAction(
  fromGroupId: string,
  studentId: string,
  toGroupId: string,
): Promise<ActionResult> {
  const auth = await authorizeTeacher();
  if (!auth.ok) return auth.result;
  if (auth.user.role !== "ADMIN") return failure("Only an administrator can move students.");
  const ids = moveStudentSchema.safeParse({ fromGroupId, studentId, toGroupId });
  if (!ids.success) return failure("Choose a batch.");
  const outcome = await moveStudent(db, { ...ids.data, now: new Date() });
  if (outcome.status !== "OK") return failure(MOVE_PROBLEMS[outcome.status]);
  await log(auth.user, "group.member_move", ids.data.fromGroupId, {
    studentId: ids.data.studentId,
    toGroupId: ids.data.toGroupId,
  });
  // The new batch's open exams, like for anyone else who joins it.
  notifyAfterResponse("student moved", (now) =>
    notifyStudentOfOpenExams(db, ids.data.studentId, now),
  );
  return success(null, `${outcome.studentName} is now in ${outcome.targetName}.`);
}
