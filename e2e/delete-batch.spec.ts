import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, readFixture } from "./fixture";
import { signIn } from "./sign-in";

test("an admin deletes a batch with exams; its students keep them and choose a new batch", async ({
  page,
  browser,
}) => {
  const { old } = readFixture();
  const context = await browser.newContext({ storageState: AUTH_FILE.admin });
  const admin = await context.newPage();
  const dialog = admin.getByRole("alertdialog");

  // From the list, leaving the students to choose.
  await admin.goto("/admin/groups");
  await admin.getByRole("button", { name: "Delete E2E old batch" }).click();
  await expect(dialog.getByText(/It has 1 student and 1 exam\./)).toBeVisible();
  await expectNoSeriousA11yViolations(admin, "delete batch");
  if (process.env.E2E_SHOTS) {
    await admin.screenshot({ path: `${process.env.E2E_SHOTS}/delete-batch.png` });
    await admin.setViewportSize({ width: 360, height: 740 });
    await admin.screenshot({ path: `${process.env.E2E_SHOTS}/delete-batch-phone.png` });
    await admin.setViewportSize({ width: 1280, height: 720 });
  }
  await dialog.getByRole("button", { name: "Delete batch" }).click();
  await expect(admin.getByText("E2E old batch deleted.")).toBeVisible();
  await expect(admin.getByRole("link", { name: "E2E old batch" })).toHaveCount(0);

  // The student writes the new one and waits for approval. Their account is older than the student
  // ID: they use the email once, give the ID, and from then on only the ID works.
  await signIn(page, E2E.oldStudentEmail, "e2e NEW");
  await expect(page).toHaveURL(/\/student\/details$/);
  await page.getByRole("combobox", { name: "Department" }).selectOption({ index: 1 });
  await page.getByRole("textbox", { name: "Student ID" }).fill(E2E.studentNo);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Another account already uses this student ID/)).toBeVisible();
  await page.getByRole("textbox", { name: "Student ID" }).fill(E2E.oldStudentNo);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/student$/);
  await page.context().clearCookies();
  await signIn(page, E2E.oldStudentEmail, "E2E new batch");
  await expect(page.getByText("Sign in with your student ID, not your email.")).toBeVisible();
  await signIn(page, E2E.oldStudentNo, "E2E new batch");
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByText(/approve you for E2E new batch/)).toBeVisible();
  // The old batch's exam is still theirs.
  await page.goto(`/student/exams/${old.examId}`);
  await expect(page.getByRole("heading", { name: old.examTitle, level: 1 })).toBeVisible();

  await admin.getByRole("link", { name: "E2E new batch" }).click();
  await admin.getByRole("button", { name: "Approve E2E Old Student" }).click();
  await expect(admin.getByText("Approved 1 student.")).toBeVisible();

  // Deleting that one too, this time moving its student along.
  await admin.goto("/admin/groups/new");
  await admin.getByLabel("Batch name").fill("E2E last batch");
  await admin.getByLabel("Code").fill("E2E-LAST");
  await admin.getByRole("button", { name: "Create batch" }).click();
  await expect(admin).toHaveURL(/\/admin\/groups\/(?!new)[^/]+$/);
  const lastBatch = admin.url();
  await admin.goto("/admin/groups");
  await admin.getByRole("button", { name: "Delete E2E new batch" }).click();
  await dialog
    .getByLabel("Its students")
    .selectOption({ label: "Move to E2E-LAST — E2E last batch" });
  await dialog.getByRole("button", { name: "Delete batch" }).click();
  await expect(admin.getByText(/1 student is now in E2E last batch\./)).toBeVisible();
  await admin.goto(lastBatch);
  await expect(admin.getByRole("cell", { name: /^E2E Old Student/ })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Approve E2E Old Student" })).toHaveCount(0);

  await admin.getByRole("button", { name: "Delete batch" }).click();
  await dialog.getByRole("button", { name: "Delete batch" }).click();
  await expect(admin).toHaveURL(/\/admin\/groups$/);
  await context.close();
});
