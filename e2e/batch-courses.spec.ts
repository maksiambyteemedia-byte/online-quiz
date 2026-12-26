import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, readFixture } from "./fixture";

test.use({ storageState: AUTH_FILE.admin });

test("an admin gives a batch several courses and moves a student into it", async ({ page }) => {
  const { join } = readFixture();
  const code = `E2E-${Date.now().toString(36)}`.toUpperCase();

  await page.goto("/admin/groups/new");
  await page.getByLabel("Batch name").fill("E2E course batch");
  await page.getByLabel("Code").fill(code);
  const courses = page.getByRole("group", { name: "Courses of this batch" }).getByRole("checkbox");
  await courses.nth(0).check();
  await courses.nth(1).check();
  await page.getByRole("button", { name: "Create batch" }).click();
  await expect(page).toHaveURL(/\/admin\/groups\/(?!new)[^/]+$/);
  const newBatch = page.url();

  // Both are kept; one can be taken off again.
  await page.reload();
  await expect(courses.nth(0)).toBeChecked();
  await expect(courses.nth(1)).toBeChecked();
  await courses.nth(0).uncheck();
  await page.getByRole("button", { name: "Save batch" }).click();
  await expect(page.getByText("Batch saved.")).toBeVisible();
  await page.reload();
  await expect(courses.nth(0)).not.toBeChecked();
  await expect(courses.nth(1)).toBeChecked();

  await page.goto(`/admin/groups/${join.groupId}`);
  await page.getByLabel("Add students by email").fill(E2E.studentEmail);
  await page.getByRole("button", { name: "Add students" }).click();
  await expect(page.getByRole("cell", { name: "E2E Student", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Move E2E Student to another batch" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoSeriousA11yViolations(page, "move student");
  await page.getByLabel("New batch").selectOption({ label: `${code} — E2E course batch` });
  await page.getByRole("button", { name: "Move student" }).click();
  await expect(page.getByText("E2E Student is now in E2E course batch.")).toBeVisible();
  await expect(page.getByText("No students in this batch yet.")).toBeVisible();

  await page.goto(newBatch);
  await expect(page.getByRole("cell", { name: "E2E Student", exact: true })).toBeVisible();
  await expect(page.getByText("Waiting", { exact: true })).toHaveCount(0);
  await expectNoSeriousA11yViolations(page, "batch with courses");

  // Leave the student in no batch, as the other tests expect.
  await page.getByRole("button", { name: "Remove E2E Student from the batch" }).click();
  await expect(page.getByText("No students in this batch yet.")).toBeVisible();
  await page.getByRole("button", { name: "Delete batch" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete batch" }).click();
  await expect(page).toHaveURL(/\/admin\/groups$/);
});
