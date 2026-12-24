import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

/** Accounts and data the end-to-end tests rely on (created by the seed and global setup). */
export const E2E = {
  studentEmail: "e2e-student@examflow.test",
  studentName: "E2E Student",
  /** The student's batch, and one they are not in. */
  batchCode: "E2E-A",
  otherBatchCode: "E2E-B",
  pendingTeacherEmail: "e2e-pending-teacher@examflow.test",
  pendingTeacherName: "E2E Pending Teacher",
  teacherEmail: "teacher@examflow.test",
  adminEmail: "admin@examflow.test",
  subjectCode: "CSE-201",
} as const;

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
  /** A draft exam without questions, where the teacher writes one. */
  draftExamId: string;
  /** Open exams of the student's batch and of the batch they are not signed in with. */
  batchExams: { own: string; other: string };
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

/** Teachers and admins have their own, shorter sign-in form. */
export async function signInAsStaff(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByRole("radio", { name: "Teacher or admin" }).check();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(demoPassword());
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signInAsStudent(
  page: Page,
  details: { name?: string; email?: string; batchCode?: string } = {},
): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Full name").fill(details.name ?? E2E.studentName);
  await page.getByLabel("Email").fill(details.email ?? E2E.studentEmail);
  const batch = page.getByLabel("Batch");
  const option = batch.locator("option", { hasText: `(${details.batchCode ?? E2E.batchCode})` });
  await batch.selectOption((await option.getAttribute("value")) ?? "");
  await page.getByLabel("Password", { exact: true }).fill(demoPassword());
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** The password of every demo account (from .env); typed only into the local login form. */
export function demoPassword(): string {
  const value = process.env.SEED_DEMO_PASSWORD;
  if (!value) throw new Error("SEED_DEMO_PASSWORD is not set.");
  return value;
}
