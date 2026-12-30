import { readFileSync } from "node:fs";
import path from "node:path";

/** Accounts and data the end-to-end tests rely on (created by the seed and global setup). */
export const E2E = {
  studentEmail: "e2e-student@examflow.test",
  studentNo: "0622210105109001",
  teacherEmail: "teacher@examflow.test",
  adminEmail: "admin@examflow.test",
  pendingTeacherEmail: "e2e-pending-teacher@examflow.test",
  /** Signed up, never confirmed their email, forgot the password: has a reset link. */
  unconfirmedTeacherEmail: "e2e-unconfirmed-teacher@examflow.test",
  unconfirmedTeacherToken: "e2e-reset-token-for-the-unconfirmed-teacher",
  /** Signed up as a teacher by mistake. */
  wrongRoleEmail: "e2e-wrong-role@examflow.test",
  /** Approved, but no administrator gave them a course; and a student of their test batch. */
  newTeacherEmail: "e2e-new-teacher@examflow.test",
  batchStudentEmail: "e2e-batch-student@examflow.test",
  batchStudentNo: "0622210105109002",
  /** The only student of a batch that is deleted during a test. Has no student ID until then. */
  oldStudentEmail: "e2e-old-student@examflow.test",
  oldStudentNo: "0622210105109005",
  /** In a batch with two class tests and a final; the second student took none of them. */
  marksStudentEmail: "e2e-marks-student@examflow.test",
  marksStudentNo: "0622210105109003",
  absentStudentEmail: "e2e-absent-student@examflow.test",
  /** Created by the sign-up test, removed again by prepare-db. */
  signupStudentEmail: "e2e-signup-student@examflow.test",
  signupStudentNo: "0622210105109006",
  fakeStudentEmail: "e2e-fake-student@examflow.test",
  subjectCode: "CSE-201",
} as const;

/** The explanation in the closed exam's question, which only teachers may see. */
export const EXPLANATION = "E2E explanation for teachers only";

/**
 * Port of the stand-in for the Claude API (e2e/ai-marking.spec.ts starts it). The app under test
 * must run with ANTHROPIC_BASE_URL pointing at it, so tests never send anything to the real API.
 */
export const AI_STUB_PORT = Number(process.env.E2E_AI_STUB_PORT ?? 3190);

export const FIXTURE_PATH = path.join(__dirname, ".fixture.json");

export const AUTH_FILE = {
  student: path.join(__dirname, ".auth", "student.json"),
  teacher: path.join(__dirname, ".auth", "teacher.json"),
  admin: path.join(__dirname, ".auth", "admin.json"),
} as const;

export type FixtureQuestion = {
  type: "SINGLE_CHOICE" | "TRUE_FALSE" | "MULTIPLE_CHOICE" | "NUMERIC";
  stem: string;
  correctOptions: string[];
  numericAnswer: string | null;
};

/** The exam's first question carries a picture (frozen into the exam only, not the bank). */
export type FixtureImage = { id: string; stem: string; alt: string };

/** An open exam with one written question, for photos of handwritten answers. */
export type FixtureWrittenExam = { examId: string; examTitle: string; stem: string };

export type E2EFixture = {
  examId: string;
  examTitle: string;
  questions: FixtureQuestion[];
  image: FixtureImage;
  written: FixtureWrittenExam;
  /** The same, in an exam whose written answers are marked by the AI. */
  ai: FixtureWrittenExam;
  /** A draft exam without questions, where the teacher writes one. */
  draftExamId: string;
  /** A one-minute exam used to lose the connection while saving. */
  offlineExamId: string;
  /** Closes ten minutes after setup: the teacher extends it while a student is inside. */
  extendExamId: string;
  /** One attempt opened in two tabs. */
  tabsExamId: string;
  /** Already closed, made when students could still see the answers, with one attempt. */
  closedExamId: string;
  closedAttemptId: string;
  /** Leaving it twice closes it. */
  secureExamId: string;
  /** The same, in fullscreen. */
  fullscreenExamId: string;
  /** The same, and the student fails: one still open, one over with an attempt closed for leaving. */
  failExamId: string;
  failedAttemptId: string;
  /** The same rule, with a written second question: for the camera. */
  cameraExamId: string;
  /** A batch the student is waiting to join, and an exam that batch is invited to. */
  join: { groupId: string; examId: string };
  /** A batch with one course and one student, created by someone else than the new teacher. */
  flow: { groupId: string; otherSubjectId: string };
  /** A batch, its course and the closed exam that becomes its final during a test. */
  marks: { groupId: string; subjectId: string; testTwoId: string };
  /** An open exam for the batch that is deleted. */
  old: { examId: string; examTitle: string };
  /** An open exam nobody is invited to yet: the teacher invites the E2E student during a test. */
  invite: { examId: string; examTitle: string };
};

/** Questions the picture-upload test creates; removed again by prepare-db. */
export const PICTURE_QUESTION_PREFIX = "E2E picture question";

/** Questions the teacher writes inside the draft exam; removed again by prepare-db. */
export const EXAM_QUESTION_PREFIX = "E2E exam question";

export function readFixture(): E2EFixture {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as E2EFixture;
}

/** The password of every demo account (from .env); typed only into the local login form. */
export function demoPassword(): string {
  const value = process.env.SEED_DEMO_PASSWORD;
  if (!value) throw new Error("SEED_DEMO_PASSWORD is not set.");
  return value;
}
