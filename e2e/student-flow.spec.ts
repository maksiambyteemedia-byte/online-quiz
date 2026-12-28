import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { E2E, readFixture } from "./fixture";
import { signIn } from "./sign-in";

const FLOW_BATCH = "E2E flow batch";

test("a student signs in only with their own batch and sees its courses", async ({ page }) => {
  const { flow } = readFixture();

  // Someone else's batch, then no batch, then the teacher choice: all refused.
  await signIn(page, E2E.batchStudentNo, "E2E join batch");
  await expect(page.getByText(/This is not your batch/)).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await expectNoSeriousA11yViolations(page, "wrong batch");

  await signIn(page, E2E.batchStudentEmail);
  await expect(page.getByText("Sign in with your student ID, not your email.")).toBeVisible();
  await expect(page.getByLabel("Batch", { exact: true })).toBeVisible();
  await page.goto("/student");
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, E2E.batchStudentNo, FLOW_BATCH);
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole("heading", { name: "My courses" })).toBeVisible();
  await expect(page.getByRole("main").getByText(FLOW_BATCH)).toBeVisible();
  await page.getByRole("link", { name: new RegExp(E2E.subjectCode) }).click();
  await expect(page).toHaveURL(/\/student\/courses\/[^/]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Database Systems" })).toBeVisible();
  await expectNoSeriousA11yViolations(page, "student course");

  // A course of another batch does not open.
  await page.goto(`/student/courses/${flow.otherSubjectId}`);
  await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
});

test("the batch has to be written before signing in", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Student ID").fill(E2E.batchStudentNo);
  await page.getByLabel("Password", { exact: true }).fill("anything");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Write your batch" })).toBeVisible();
});
