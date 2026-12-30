/**
 * Prepares the database for an end-to-end run (`tsx e2e/prepare-db.ts`, started by the
 * Playwright global setup because the generated Prisma client is an ES module). It only touches its own data: an "E2E student"
 * account and exams whose title starts with "E2E ", recreated on every run so tests are
 * repeatable and never consume the demo accounts' attempts. Run it against a development or
 * test database only (never production).
 */
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { PrismaNeon } from "@prisma/adapter-neon";
import sharp from "sharp";
import { PrismaClient } from "../src/generated/prisma/client";
import { startAttempt } from "../src/features/attempts/attempt-service";
import { publishExam } from "../src/features/exams/publish-service";
import { hashPassword } from "../src/lib/auth/password";
import { hashToken } from "../src/lib/auth/tokens";
import { processQuestionImage } from "../src/lib/images/question-image";
import {
  E2E,
  EXAM_QUESTION_PREFIX,
  EXPLANATION,
  FIXTURE_PATH,
  PICTURE_QUESTION_PREFIX,
  type E2EFixture,
  type FixtureQuestion,
} from "./fixture";

const PICTURE_ALT = "Bar chart with three blue bars of rising height";

/** A small generated chart, so the run needs no image files. */
async function testPicture(): Promise<Buffer> {
  const bar = (height: number) =>
    sharp({ create: { width: 80, height, channels: 3, background: "#1d4ed8" } })
      .png()
      .toBuffer();
  return sharp({ create: { width: 480, height: 240, channels: 3, background: "#f8fafc" } })
    .composite([
      { input: await bar(60), left: 60, top: 160 },
      { input: await bar(120), left: 200, top: 100 },
      { input: await bar(200), left: 340, top: 20 },
    ])
    .png()
    .toBuffer();
}

const QUESTION_TYPES = ["SINGLE_CHOICE", "TRUE_FALSE", "MULTIPLE_CHOICE", "NUMERIC"] as const;

async function prepare() {
  if (process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error("Refusing to prepare end-to-end data in a production environment.");
  }
  const password = process.env.SEED_DEMO_PASSWORD;
  const connectionString = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!password || !connectionString) {
    throw new Error(
      "E2E tests need DATABASE_URL and SEED_DEMO_PASSWORD (run `npm run db:seed` first).",
    );
  }
  const db = new PrismaClient({ adapter: new PrismaNeon({ connectionString }) });
  try {
    const now = new Date();
    const [teacher, subject, studentRole] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { email: E2E.teacherEmail } }),
      db.subject.findUniqueOrThrow({ where: { code: E2E.subjectCode } }),
      db.role.findUniqueOrThrow({ where: { name: "STUDENT" } }),
    ]);

    const department = await db.department.findFirstOrThrow();
    await db.user.deleteMany({
      where: { email: { in: [E2E.signupStudentEmail, E2E.fakeStudentEmail] } },
    });
    await db.department.deleteMany({ where: { name: { startsWith: "E2E " } } });
    const student = await db.user.upsert({
      where: { email: E2E.studentEmail },
      update: {
        status: "ACTIVE",
        emailVerifiedAt: now,
        roleId: studentRole.id,
        studentNo: E2E.studentNo,
        departmentId: department.id,
      },
      create: {
        studentNo: E2E.studentNo,
        departmentId: department.id,
        email: E2E.studentEmail,
        name: "E2E Student",
        passwordHash: await hashPassword(password),
        roleId: studentRole.id,
        emailVerifiedAt: now,
      },
    });

    // Remove earlier runs' exams (attempts and results first: they restrict deletion).
    const old = await db.exam.findMany({
      where: { title: { startsWith: "E2E " }, createdById: teacher.id },
      select: { id: true },
    });
    const oldIds = old.map((e) => e.id);
    await db.result.deleteMany({ where: { examId: { in: oldIds } } });
    await db.attempt.deleteMany({ where: { examId: { in: oldIds } } });
    await db.exam.deleteMany({ where: { id: { in: oldIds } } });
    await db.notification.deleteMany({ where: { userId: student.id } });
    // Questions made by the picture-upload and exam-question tests, then unused pictures.
    await db.question.deleteMany({
      where: {
        authorId: teacher.id,
        OR: [
          { stem: { startsWith: PICTURE_QUESTION_PREFIX } },
          { stem: { startsWith: EXAM_QUESTION_PREFIX } },
        ],
        examQuestions: { none: {} },
      },
    });
    await db.questionImage.deleteMany({
      where: { uploadedById: teacher.id, questions: { none: {} }, examQuestions: { none: {} } },
    });

    // Login attempts are rate limited; a test database starts every run with a clean slate.
    await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "login:" } } });

    // One question of each auto-graded type from the subject's banks.
    const picked = [];
    for (const type of QUESTION_TYPES) {
      const question = await db.question.findFirst({
        where: { type, archived: false, bank: { subjectId: subject.id, ownerId: teacher.id } },
        orderBy: { createdAt: "asc" },
        include: { options: { orderBy: { position: "asc" } } },
      });
      if (!question) throw new Error(`The seed has no ${type} question in ${E2E.subjectCode}.`);
      picked.push(question);
    }

    const exam = await db.exam.create({
      data: {
        subjectId: subject.id,
        createdById: teacher.id,
        title: `E2E quiz ${now.toISOString().slice(0, 16)}`,
        instructions: "Created by the end-to-end tests.",
        durationMinutes: 30,
        startsAt: new Date(now.getTime() + 60_000),
        endsAt: new Date(now.getTime() + 3 * 60 * 60_000),
        passMarks: "1",
        maxAttempts: 5,
        requireFullscreen: false,
        resultsVisibility: "IMMEDIATE",
        reviewMode: "FULL",
        questions: {
          create: picked.map((q, position) => ({
            questionId: q.id,
            position,
            marks: q.defaultMarks,
          })),
        },
        assignments: { create: { studentId: student.id, assignedById: teacher.id } },
      },
    });
    const outcome = await publishExam(db, exam.id, now);
    if (!outcome.ok)
      throw new Error(`Could not publish the E2E exam: ${outcome.problems.join(" ")}`);
    // Open it now (publishing needs a future start, so it was moved back afterwards).
    await db.exam.update({
      where: { id: exam.id },
      data: { startsAt: new Date(now.getTime() - 60_000) },
    });

    // Give the first question a picture in this exam's frozen copy (the bank stays unchanged).
    const processed = await processQuestionImage(await testPicture());
    if (!processed.ok) throw new Error(`Could not prepare the test picture: ${processed.error}`);
    const picture = await db.questionImage.create({
      data: {
        data: new Uint8Array(processed.image.data),
        width: processed.image.width,
        height: processed.image.height,
        sizeBytes: processed.image.sizeBytes,
        uploadedById: teacher.id,
      },
    });
    const firstRow = await db.examQuestion.findFirstOrThrow({
      where: { examId: exam.id, questionId: picked[0]!.id },
    });
    await db.examQuestion.update({
      where: { id: firstRow.id },
      data: {
        imageId: picture.id,
        snapshot: {
          ...(firstRow.snapshot as Record<string, unknown>),
          image: { id: picture.id, alt: PICTURE_ALT, width: picture.width, height: picture.height },
        },
      },
    });

    // An open exam with one written question (students may add photos of their paper).
    const essay = await db.question.findFirst({
      where: {
        type: "ESSAY",
        archived: false,
        bank: { subjectId: subject.id, ownerId: teacher.id },
      },
      orderBy: { createdAt: "asc" },
    });
    if (!essay) throw new Error(`The seed has no ESSAY question in ${E2E.subjectCode}.`);
    const written = await db.exam.create({
      data: {
        subjectId: subject.id,
        createdById: teacher.id,
        title: `E2E written ${now.toISOString().slice(0, 16)}`,
        durationMinutes: 30,
        startsAt: new Date(now.getTime() + 60_000),
        endsAt: new Date(now.getTime() + 3 * 60 * 60_000),
        resultsVisibility: "IMMEDIATE",
        reviewMode: "FULL",
        questions: {
          create: { questionId: essay.id, position: 0, marks: essay.defaultMarks },
        },
        assignments: { create: { studentId: student.id, assignedById: teacher.id } },
      },
    });
    const writtenOutcome = await publishExam(db, written.id, now);
    if (!writtenOutcome.ok) {
      throw new Error(`Could not publish the written exam: ${writtenOutcome.problems.join(" ")}`);
    }
    await db.exam.update({
      where: { id: written.id },
      data: { startsAt: new Date(now.getTime() - 60_000) },
    });

    // A "Written + MCQ" exam, whose written answers the AI marks (a stand-in for it in tests).
    const ai = await db.exam.create({
      data: {
        subjectId: subject.id,
        createdById: teacher.id,
        title: `E2E AI marking ${now.toISOString().slice(0, 16)}`,
        kind: "WRITTEN_MCQ",
        durationMinutes: 30,
        maxAttempts: 5,
        startsAt: new Date(now.getTime() + 60_000),
        endsAt: new Date(now.getTime() + 3 * 60 * 60_000),
        resultsVisibility: "IMMEDIATE",
        reviewMode: "FULL",
        questions: { create: { questionId: essay.id, position: 0, marks: "5" } },
        assignments: { create: { studentId: student.id, assignedById: teacher.id } },
      },
    });
    const aiOutcome = await publishExam(db, ai.id, now);
    if (!aiOutcome.ok) {
      throw new Error(`Could not publish the AI exam: ${aiOutcome.problems.join(" ")}`);
    }
    await db.exam.update({
      where: { id: ai.id },
      data: { startsAt: new Date(now.getTime() - 60_000) },
    });

    // A draft without questions: the teacher writes one inside it.
    const draft = await db.exam.create({
      data: {
        subjectId: subject.id,
        createdById: teacher.id,
        title: `E2E draft ${now.toISOString().slice(0, 16)}`,
        kind: "WRITTEN_MCQ",
        durationMinutes: 20,
        startsAt: new Date(now.getTime() + 24 * 60 * 60_000),
        endsAt: new Date(now.getTime() + 48 * 60 * 60_000),
      },
    });

    // An open exam with no invitations: a test invites the E2E student and checks the bell.
    const inviteExam = await db.exam.create({
      data: {
        subjectId: subject.id,
        createdById: teacher.id,
        title: `E2E invite ${now.toISOString().slice(0, 16)}`,
        durationMinutes: 20,
        startsAt: new Date(now.getTime() + 60_000),
        endsAt: new Date(now.getTime() + 3 * 60 * 60_000),
        questions: {
          create: { questionId: picked[0]!.id, position: 0, marks: picked[0]!.defaultMarks },
        },
      },
    });
    const inviteOutcome = await publishExam(db, inviteExam.id, now);
    if (!inviteOutcome.ok) {
      throw new Error(`Could not publish the invite exam: ${inviteOutcome.problems.join(" ")}`);
    }
    await db.exam.update({
      where: { id: inviteExam.id },
      data: { startsAt: new Date(now.getTime() - 60_000) },
    });

    // A one-minute exam for the lost-connection tests (submit by hand, then at time-up).
    const offline = await db.exam.create({
      data: {
        subjectId: subject.id,
        createdById: teacher.id,
        title: `E2E offline ${now.toISOString().slice(0, 16)}`,
        durationMinutes: 1,
        startsAt: new Date(now.getTime() + 60_000),
        endsAt: new Date(now.getTime() + 3 * 60 * 60_000),
        maxAttempts: 2,
        questions: {
          create: { questionId: picked[0]!.id, position: 0, marks: picked[0]!.defaultMarks },
        },
        assignments: { create: { studentId: student.id, assignedById: teacher.id } },
      },
    });
    const offlineOutcome = await publishExam(db, offline.id, now);
    if (!offlineOutcome.ok) {
      throw new Error(`Could not publish the offline exam: ${offlineOutcome.problems.join(" ")}`);
    }
    await db.exam.update({
      where: { id: offline.id },
      data: { startsAt: new Date(now.getTime() - 60_000) },
    });

    const sample = picked[0]!;
    // Whole minutes, as the settings form sends them.
    const minute = Math.floor(now.getTime() / 60_000) * 60_000;
    // Running exams: one closes soon (to be extended), one is for two tabs on one attempt,
    // and one has already closed after a student took it.
    const extra = async (
      name: string,
      closesInMinutes: number,
      more: {
        closeOnLeave?: boolean;
        failOnLeave?: boolean;
        requireFullscreen?: boolean;
        shuffleQuestions?: boolean;
        maxAttempts?: number;
      } = {},
      asked: ReadonlyArray<Pick<typeof essay, "id" | "defaultMarks">> = [sample],
    ) => {
      const created = await db.exam.create({
        data: {
          subjectId: subject.id,
          createdById: teacher.id,
          title: `E2E ${name} ${now.toISOString().slice(0, 16)}`,
          durationMinutes: 30,
          startsAt: new Date(minute + 120_000),
          endsAt: new Date(minute + closesInMinutes * 60_000),
          resultsVisibility: "IMMEDIATE",
          reviewMode: "FULL",
          ...more,
          questions: {
            create: asked.map((q, position) => ({
              questionId: q.id,
              position,
              marks: q.defaultMarks,
            })),
          },
          assignments: { create: { studentId: student.id, assignedById: teacher.id } },
        },
      });
      const published = await publishExam(db, created.id, now);
      if (!published.ok) {
        throw new Error(`Could not publish the ${name} exam: ${published.problems.join(" ")}`);
      }
      await db.exam.update({
        where: { id: created.id },
        data: { startsAt: new Date(minute - 60_000) },
      });
      return created.id;
    };
    const extendExamId = await extra("extend", 10);
    const tabsExamId = await extra("tabs", 180);
    const secureExamId = await extra("secure", 180, { closeOnLeave: true, maxAttempts: 3 });
    const fullscreenExamId = await extra("fullscreen", 180, {
      closeOnLeave: true,
      requireFullscreen: true,
    });
    const cameraExamId = await extra(
      "camera",
      180,
      { closeOnLeave: true, shuffleQuestions: false },
      [sample, essay],
    );
    const fail = { closeOnLeave: true, failOnLeave: true };
    const failExamId = await extra("fail", 180, fail);
    const failedExamId = await extra("failed", 180, fail);
    const left = await startAttempt(db, {
      examId: failedExamId,
      studentId: student.id,
      now,
      seed: 1,
      userAgent: null,
    });
    if (!left.ok) throw new Error(`Could not start the failed exam: ${left.message}`);
    const { id: failedAttemptId } = await db.attempt.findFirstOrThrow({
      where: { examId: failedExamId, studentId: student.id },
      select: { id: true },
    });
    await db.attempt.update({
      where: { id: failedAttemptId },
      data: {
        startedAt: new Date(now.getTime() - 120_000),
        status: "SUBMITTED",
        submitReason: "VIOLATION",
        submittedAt: new Date(now.getTime() - 60_000),
        activeLock: null,
        leaveCount: 2,
      },
    });
    await db.exam.update({
      where: { id: failedExamId },
      data: { endsAt: new Date(now.getTime() - 1_000) },
    });
    const closedExamId = await extra("closed", 180);
    const taken = await startAttempt(db, {
      examId: closedExamId,
      studentId: student.id,
      now,
      seed: 1,
      userAgent: null,
    });
    if (!taken.ok) throw new Error(`Could not start the closed exam: ${taken.message}`);
    const closedAttempt = await db.attempt.findFirstOrThrow({
      where: { examId: closedExamId, studentId: student.id },
      select: { id: true },
    });
    // Its time ran out too, so the student gets the result page.
    await db.attempt.update({
      where: { id: closedAttempt.id },
      data: {
        startedAt: new Date(now.getTime() - 120_000),
        deadlineAt: new Date(now.getTime() - 60_000),
      },
    });
    // The bank question may have no explanation, so this exam's frozen copy gets one.
    const closedQuestion = await db.examQuestion.findFirstOrThrow({
      where: { examId: closedExamId },
    });
    await db.examQuestion.update({
      where: { id: closedQuestion.id },
      data: {
        snapshot: {
          ...(closedQuestion.snapshot as Record<string, unknown>),
          explanation: EXPLANATION,
        },
      },
    });
    await db.exam.update({
      where: { id: closedExamId },
      data: { endsAt: new Date(now.getTime() - 1_000) },
    });

    // A batch the E2E student has asked to join, with an open exam.
    await db.group.deleteMany({ where: { code: "E2E-JOIN" } });
    const batch = await db.group.create({
      data: {
        name: "E2E join batch",
        code: "E2E-JOIN",
        createdById: teacher.id,
        members: { create: { studentId: student.id, approvedAt: null } },
      },
    });
    const batchExamId = await extra("batch", 180);
    await db.examAssignment.deleteMany({ where: { examId: batchExamId } });
    await db.examAssignment.create({
      data: { examId: batchExamId, groupId: batch.id, assignedById: teacher.id },
    });

    // A self-registered teacher nobody has approved yet.
    const teacherRole = await db.role.findUniqueOrThrow({ where: { name: "TEACHER" } });
    await db.user.upsert({
      where: { email: E2E.pendingTeacherEmail },
      update: { approvedAt: null },
      create: {
        email: E2E.pendingTeacherEmail,
        name: "E2E Pending Teacher",
        passwordHash: await hashPassword(password),
        roleId: teacherRole.id,
        emailVerifiedAt: now,
        approvedAt: null,
      },
    });

    // Two more waiting teachers: one confirms by resetting the password, one becomes a student.
    await db.user.deleteMany({
      where: { email: { in: [E2E.unconfirmedTeacherEmail, E2E.wrongRoleEmail] } },
    });
    await db.user.create({
      data: {
        email: E2E.unconfirmedTeacherEmail,
        name: "E2E Unconfirmed Teacher",
        passwordHash: await hashPassword(`${password}-forgotten`),
        roleId: teacherRole.id,
        approvedAt: null,
        authTokens: {
          create: {
            type: "PASSWORD_RESET",
            tokenHash: hashToken(E2E.unconfirmedTeacherToken),
            expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
          },
        },
      },
    });
    await db.user.create({
      data: {
        email: E2E.wrongRoleEmail,
        name: "E2E Wrong Role",
        passwordHash: await hashPassword(password),
        roleId: teacherRole.id,
        emailVerifiedAt: now,
        approvedAt: null,
      },
    });

    // An approved teacher without any course, and a batch (not theirs) with one course.
    const newTeacher = await db.user.upsert({
      where: { email: E2E.newTeacherEmail },
      update: { approvedAt: now, status: "ACTIVE" },
      create: {
        email: E2E.newTeacherEmail,
        name: "E2E New Teacher",
        passwordHash: await hashPassword(password),
        roleId: teacherRole.id,
        emailVerifiedAt: now,
        approvedAt: now,
      },
    });
    await db.exam.deleteMany({ where: { createdById: newTeacher.id } });
    await db.question.deleteMany({ where: { bank: { ownerId: newTeacher.id } } });
    await db.questionBank.deleteMany({ where: { ownerId: newTeacher.id } });
    const batchStudent = await db.user.upsert({
      where: { email: E2E.batchStudentEmail },
      update: { status: "ACTIVE", emailVerifiedAt: now, studentNo: E2E.batchStudentNo },
      create: {
        studentNo: E2E.batchStudentNo,
        departmentId: department.id,
        email: E2E.batchStudentEmail,
        name: "E2E Batch Student",
        passwordHash: await hashPassword(password),
        roleId: studentRole.id,
        emailVerifiedAt: now,
      },
    });
    await db.notification.deleteMany({ where: { userId: batchStudent.id } });

    // A batch with a student and an open exam that a test deletes, and an empty new batch.
    const oldStudent = await db.user.upsert({
      where: { email: E2E.oldStudentEmail },
      update: { status: "ACTIVE", emailVerifiedAt: now, studentNo: null, batchText: null },
      create: {
        email: E2E.oldStudentEmail,
        name: "E2E Old Student",
        passwordHash: await hashPassword(password),
        roleId: studentRole.id,
        emailVerifiedAt: now,
      },
    });
    await db.groupMember.deleteMany({ where: { studentId: oldStudent.id } });
    await db.group.deleteMany({ where: { code: { in: ["E2E-OLD", "E2E-NEW", "E2E-LAST"] } } });
    const oldBatch = await db.group.create({
      data: {
        name: "E2E old batch",
        code: "E2E-OLD",
        createdById: teacher.id,
        members: { create: { studentId: oldStudent.id, approvedAt: now } },
      },
    });
    await db.group.create({
      data: { name: "E2E new batch", code: "E2E-NEW", createdById: teacher.id },
    });
    const oldExamId = await extra("old batch", 180);
    await db.examAssignment.deleteMany({ where: { examId: oldExamId } });
    await db.examAssignment.create({
      data: { examId: oldExamId, groupId: oldBatch.id, assignedById: teacher.id },
    });
    const oldExam = await db.exam.findUniqueOrThrow({ where: { id: oldExamId } });
    await db.group.deleteMany({ where: { code: "E2E-FLOW" } });
    const flowBatch = await db.group.create({
      data: {
        name: "E2E flow batch",
        code: "E2E-FLOW",
        createdById: teacher.id,
        subjects: { create: { subjectId: subject.id } },
        members: { create: { studentId: batchStudent.id, approvedAt: now } },
      },
    });
    const otherSubject = await db.subject.findFirstOrThrow({
      where: { id: { not: subject.id }, archived: false },
    });

    // Class tests and a final, all closed: one student was marked, the other never came.
    const marksCourse = await db.subject.upsert({
      where: { code: "E2E-MARKS" },
      update: { classTestPercent: 30, archived: false },
      create: { code: "E2E-MARKS", name: "E2E Marks Course" },
    });
    const [marksStudentId, absentStudentId] = await Promise.all(
      [
        { email: E2E.marksStudentEmail, name: "E2E Marks Student", studentNo: E2E.marksStudentNo },
        { email: E2E.absentStudentEmail, name: "E2E Absent Student", studentNo: null },
      ].map(async ({ email, name, studentNo }) => {
        const user = await db.user.upsert({
          where: { email },
          update: { status: "ACTIVE", emailVerifiedAt: now, studentNo },
          create: {
            email,
            name,
            studentNo,
            departmentId: department.id,
            passwordHash: await hashPassword(password),
            roleId: studentRole.id,
            emailVerifiedAt: now,
          },
        });
        return user.id;
      }),
    );
    await db.group.deleteMany({ where: { code: "E2E-MARKS" } });
    const marksBatch = await db.group.create({
      data: {
        name: "E2E marks batch",
        code: "E2E-MARKS",
        createdById: teacher.id,
        subjects: { create: { subjectId: marksCourse.id } },
        members: {
          create: [marksStudentId!, absentStudentId!].map((studentId) => ({
            studentId,
            approvedAt: now,
          })),
        },
      },
    });
    const markedExam = async (
      title: string,
      courseRole: "CLASS_TEST_1" | "CLASS_TEST_2" | "FINAL",
      score: number,
    ) => {
      // Whole minutes, as the exam form stores them.
      const minute = Math.floor(now.getTime() / 60_000) * 60_000;
      const startedAt = new Date(minute - 2 * 60 * 60_000);
      const submittedAt = new Date(minute - 90 * 60_000);
      const { id } = await db.exam.create({
        data: {
          subjectId: marksCourse.id,
          createdById: teacher.id,
          title: `E2E marks ${title}`,
          courseRole,
          status: "PUBLISHED",
          publishedAt: startedAt,
          durationMinutes: 30,
          startsAt: startedAt,
          endsAt: new Date(minute - 60 * 60_000),
          totalMarks: "10",
          resultsVisibility: "IMMEDIATE",
          assignments: { create: { groupId: marksBatch.id, assignedById: teacher.id } },
        },
      });
      const attempt = await db.attempt.create({
        data: {
          examId: id,
          studentId: marksStudentId!,
          attemptNo: 1,
          status: "SUBMITTED",
          startedAt,
          deadlineAt: submittedAt,
          submittedAt,
          submitReason: "STUDENT",
          activeLock: null,
          seed: 1,
        },
      });
      await db.result.create({
        data: {
          attemptId: attempt.id,
          examId: id,
          studentId: marksStudentId!,
          score: String(score),
          maxScore: "10",
          percentage: String(score * 10),
          passed: true,
          status: "FINAL",
        },
      });
      return id;
    };
    await markedExam("test one", "CLASS_TEST_1", 2);
    const testTwoId = await markedExam("test two", "CLASS_TEST_2", 8);
    // Saved as a final before that choice was taken away: it must not count.
    await markedExam("final", "FINAL", 6);

    const questions: FixtureQuestion[] = picked.map((q) => ({
      type: q.type as FixtureQuestion["type"],
      stem: q.stem,
      correctOptions: q.options.filter((o) => o.isCorrect).map((o) => o.text),
      numericAnswer: q.numericAnswer?.toString() ?? null,
    }));
    const fixture: E2EFixture = {
      examId: exam.id,
      examTitle: exam.title,
      questions,
      image: { id: picture.id, stem: picked[0]!.stem, alt: PICTURE_ALT },
      written: { examId: written.id, examTitle: written.title, stem: essay.stem },
      ai: { examId: ai.id, examTitle: ai.title, stem: essay.stem },
      draftExamId: draft.id,
      offlineExamId: offline.id,
      extendExamId,
      tabsExamId,
      secureExamId,
      fullscreenExamId,
      failExamId,
      failedAttemptId,
      cameraExamId,
      closedExamId,
      closedAttemptId: closedAttempt.id,
      join: { groupId: batch.id, examId: batchExamId },
      flow: { groupId: flowBatch.id, otherSubjectId: otherSubject.id },
      marks: { groupId: marksBatch.id, subjectId: marksCourse.id, testTwoId },
      old: { examId: oldExam.id, examTitle: oldExam.title },
      invite: { examId: inviteExam.id, examTitle: inviteExam.title },
    };
    writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2));
  } finally {
    await db.$disconnect();
  }
}

prepare().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
