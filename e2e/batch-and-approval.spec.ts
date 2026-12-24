import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, readFixture, signInAsStaff, signInAsStudent } from "./fixture";

/** Students sign in with name and batch; teachers who sign up wait for an administrator. */
test.describe.configure({ mode: "serial" });

test("any wrong student detail gives the same message", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("Full name")).toBeVisible();
  await expectNoSeriousA11yViolations(page, "student sign-in");

  const alert = page.getByRole("alert").filter({ hasText: /We could not sign you in/ });
  const messages: string[] = [];
  // Few on purpose: one address may only try five times in 15 minutes.
  for (const wrong of [
    { name: "Someone Else" },
    { batchCode: "CSE-3A" },
    { email: "nobody-e2e@examflow.test" },
  ]) {
    await signInAsStudent(page, wrong);
    await expect(alert).toBeVisible();
    messages.push(await alert.innerText());
    await expect(page).toHaveURL(/\/login/);
  }
  expect(new Set(messages).size).toBe(1);
});

test("a student cannot skip the batch with the teacher form", async ({ page }) => {
  await signInAsStaff(page, E2E.studentEmail);
  await expect(page.getByRole("alert").filter({ hasText: /email or password/i })).toBeVisible();
});

test("a student sees only the exams of the batch they signed in with", async ({
  page,
  browser,
}) => {
  const { batchExams } = readFixture();
  // The name is not case-sensitive.
  await signInAsStudent(page, {
    name: E2E.studentName.toUpperCase(),
    batchCode: E2E.otherBatchCode,
  });
  await expect(page).toHaveURL(/\/student$/);
  const link = page.getByRole("link", { name: batchExams.other });
  await expect(link).toBeVisible();
  await expect(page.getByRole("link", { name: batchExams.own })).toBeHidden();
  await link.click();
  await expect(page.getByRole("button", { name: "Start exam" })).toBeVisible();
  const otherBatchUrl = page.url();

  // The same student, signed in with their first batch: neither listed nor open by its address.
  const own = await browser.newContext({ storageState: AUTH_FILE.student });
  try {
    const home = await own.newPage();
    await home.goto("/student");
    await expect(home.getByRole("link", { name: batchExams.own })).toBeVisible();
    await expect(home.getByRole("link", { name: batchExams.other })).toBeHidden();
    await home.goto(otherBatchUrl);
    await expect(home.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(home.getByRole("button", { name: "Start exam" })).toBeHidden();
  } finally {
    await own.close();
  }
});

test("a new teacher waits until an administrator approves them", async ({ page, browser }) => {
  await signInAsStaff(page, E2E.pendingTeacherEmail);
  await expect(page).toHaveURL(/\/pending-approval$/);
  await expect(page.getByText("Your account is waiting for admin approval.")).toBeVisible();
  await expectNoSeriousA11yViolations(page, "waiting for approval");
  for (const path of ["/teacher", "/teacher/exams/new", "/teacher/questions"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/pending-approval$/);
  }
  expect((await page.request.get("/api/questions/export")).status()).toBe(403);

  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  try {
    const list = await admin.newPage();
    await list.goto("/admin");
    await list
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Pending teachers" })
      .click();
    const row = list.getByRole("row").filter({ hasText: E2E.pendingTeacherEmail });
    await expect(row).toBeVisible();
    await expectNoSeriousA11yViolations(list, "pending teachers");
    await row.getByRole("button", { name: `Approve ${E2E.pendingTeacherName}` }).click();
    await expect(list.getByText("Teacher approved.")).toBeVisible();
    await expect(row).toBeHidden();
  } finally {
    await admin.close();
  }

  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/teacher$/);
});
