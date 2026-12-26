import { expect, test } from "@playwright/test";
import { AUTH_FILE, readFixture } from "./fixture";

test.use({ storageState: AUTH_FILE.student });

test("a batch picked at sign-up opens nothing until an admin approves", async ({
  page,
  browser,
}) => {
  const { join } = readFixture();
  const start = page.getByRole("button", { name: /^Start (exam|attempt)/ });

  await page.goto("/student");
  await expect(page.getByText(/Waiting for an administrator to approve you/)).toBeVisible();
  await page.goto(`/student/exams/${join.examId}`);
  await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();

  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  const groups = await admin.newPage();
  await groups.goto(`/admin/groups/${join.groupId}`);
  await groups.getByRole("button", { name: "Approve E2E Student" }).click();
  await expect(groups.getByText("Approved 1 student.")).toBeVisible();

  await page.goto(`/student/exams/${join.examId}`);
  await expect(start).toBeVisible();

  // Leave the student as the other tests expect them: in no batch.
  await groups.getByRole("button", { name: "Remove E2E Student from the batch" }).click();
  await expect(groups.getByText("No students in this batch yet.")).toBeVisible();
  await admin.close();
});

test.describe("batch numbers", () => {
  test.use({ storageState: AUTH_FILE.teacher });

  test("a teacher invites a batch by typing its number", async ({ page }) => {
    await page.goto(`/teacher/exams/${readFixture().tabsExamId}/assign`);
    await page.getByLabel("Batch number").fill("no-such-batch");
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page.getByText("No batch has the number NO-SUCH-BATCH.")).toBeVisible();

    await page.getByLabel("Batch number").fill("e2e-join");
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page.getByText("Batch E2E-JOIN", { exact: false })).toBeVisible();
  });
});

test.describe("signing up", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a batch that no longer exists is refused", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel(/name/i).first().fill("E2E Nobody");
    await page.getByLabel("Email").fill("e2e-nobody@examflow.test");
    const batch = page.getByLabel("Batch", { exact: true });
    await batch.selectOption({ index: 1 });
    await batch.evaluate((select: HTMLSelectElement) => {
      select.options[1]!.value = "deleted-batch";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.getByLabel("Password", { exact: true }).fill("Long-enough-passw0rd!");
    await page.getByLabel("Confirm password").fill("Long-enough-passw0rd!");
    await page.getByRole("button", { name: "Create student account" }).click();
    await expect(page.getByText(/This batch no longer exists/)).toBeVisible();
  });
});
