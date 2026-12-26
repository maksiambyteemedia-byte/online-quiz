import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, readFixture } from "./fixture";
import { signIn } from "./sign-in";

const FLOW_BATCH = "E2E flow batch";

test("a student signs in only with their own batch and sees its courses", async ({ page }) => {
  const { flow } = readFixture();

  // Someone else's batch, then no batch, then the teacher choice: all refused.
  await signIn(page, E2E.batchStudentEmail, "E2E join batch");
  await expect(page.getByText(/This is not your batch/)).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await expectNoSeriousA11yViolations(page, "wrong batch");

  await signIn(page, E2E.batchStudentEmail);
  await expect(page.getByText("Choose your batch, then sign in again.")).toBeVisible();
  await expect(page.getByLabel("Batch", { exact: true })).toBeVisible();
  await page.goto("/student");
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, E2E.batchStudentEmail, FLOW_BATCH);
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

test("the batch has to be chosen before signing in", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E.batchStudentEmail);
  await page.getByLabel("Password", { exact: true }).fill("anything");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose your batch" })).toBeVisible();
});

test("a new student picks a batch from the list and waits in it for approval", async ({
  page,
  browser,
}) => {
  const { flow } = readFixture();
  await page.goto("/register");
  await page.getByLabel("Full name").fill("E2E Signup Student");
  await page.getByLabel("Email").fill(E2E.signupStudentEmail);
  await page.getByLabel("Password", { exact: true }).fill("Long-enough-passw0rd!");
  await page.getByLabel("Confirm password").fill("Long-enough-passw0rd!");
  await page.getByRole("button", { name: "Create student account" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose your batch" })).toBeVisible();
  await page.getByLabel("Batch", { exact: true }).selectOption({ label: FLOW_BATCH });
  await page.getByRole("button", { name: "Create student account" }).click();
  await expect(page.getByText(/sent a confirmation link/)).toBeVisible();

  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  const batch = await admin.newPage();
  await batch.goto(`/admin/groups/${flow.groupId}`);
  await expect(batch.getByRole("button", { name: "Approve E2E Signup Student" })).toBeVisible();
  await admin.close();
});
