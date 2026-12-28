import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, readFixture } from "./fixture";

const PASSWORD = "Long-enough-passw0rd!";

async function shot(page: Page, name: string) {
  if (!process.env.E2E_SHOTS) return;
  const size = page.viewportSize()!;
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/id-${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/id-${name}-phone.png`, fullPage: true });
  await page.setViewportSize(size);
}

async function signUp(page: Page, who: { name: string; email: string; batch: string }) {
  await page.goto("/register");
  await page.getByLabel("Full name").fill(who.name);
  await page.getByLabel("Email").fill(who.email);
  await page
    .getByLabel("Department")
    .selectOption({ label: "Computer Science & Engineering (CSE)" });
  await page.getByLabel("Student ID").fill(E2E.signupStudentNo);
  await page.getByLabel("Batch", { exact: true }).fill(who.batch);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create student account" }).click();
}

test("a student signs up with ID, department and a written batch; an admin rejects the fake and approves the real one", async ({
  page,
  browser,
}) => {
  const { flow } = readFixture();
  await page.goto("/register");
  await page.getByRole("button", { name: "Create student account" }).click();
  await expect(page.getByText("Enter the 16 digits of your student ID")).toBeVisible();
  await expect(page.getByText("Write your batch, for example 52nd")).toBeVisible();
  await expectNoSeriousA11yViolations(page, "sign-up");
  await shot(page, "sign-up");

  // Nothing is recognised in this batch, and the student ID belongs to someone else.
  await signUp(page, { name: "E2E Fake", email: E2E.fakeStudentEmail, batch: "some batch" });
  await expect(page.getByText(/sent a confirmation link/)).toBeVisible();

  const context = await browser.newContext({ storageState: AUTH_FILE.admin });
  const admin = await context.newPage();
  await admin.goto("/admin/approvals");
  const fake = admin.getByRole("listitem").filter({ hasText: E2E.fakeStudentEmail });
  await expect(fake.getByText(E2E.signupStudentNo)).toBeVisible();
  await expect(fake.getByText("some batch")).toBeVisible();
  await expect(fake.getByRole("button", { name: "Approve E2E Fake" })).toBeDisabled();
  await expectNoSeriousA11yViolations(admin, "approvals");
  await shot(admin, "approvals");
  await fake.getByRole("button", { name: "Reject E2E Fake" }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "Reject account" }).click();
  await expect(admin.getByText("E2E Fake is rejected and cannot sign in.")).toBeVisible();
  await expect(fake).toHaveCount(0);

  // The ID is free again for its owner, whose batch is recognised however it is written.
  await signUp(page, { name: "E2E Real", email: E2E.signupStudentEmail, batch: "e2e FLOW" });
  await expect(page.getByText(/sent a confirmation link/)).toBeVisible();
  await admin.goto("/admin/approvals");
  const real = admin.getByRole("listitem").filter({ hasText: E2E.signupStudentEmail });
  await expect(real.getByRole("combobox")).toHaveValue(flow.groupId);
  await real.getByRole("button", { name: "Approve E2E Real" }).click();
  await expect(admin.getByText("E2E Real is approved for E2E flow batch.")).toBeVisible();
  await admin.goto(`/admin/groups/${flow.groupId}`);
  await expect(admin.getByText(new RegExp(`ID ${E2E.signupStudentNo}`))).toBeVisible();
  // Leave the batch as the other tests expect it.
  await admin.getByRole("button", { name: "Remove E2E Real from the batch" }).click();
  await expect(admin.getByText("Student removed from the batch.")).toBeVisible();
  await context.close();
});

test.describe("departments", () => {
  test.use({ storageState: AUTH_FILE.admin });

  test("an admin adds, renames and deletes one", async ({ page }) => {
    await page.goto("/admin/settings");
    await page.getByLabel("New department").fill("E2E Department");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const name = page.getByLabel("Name of E2E Department", { exact: true });
    await name.fill("E2E Renamed");
    await page.getByRole("button", { name: "Rename E2E Department" }).click();
    await expect(page.getByText("Department renamed.")).toBeVisible();
    await shot(page, "departments");
    await page.getByRole("button", { name: "Delete E2E Renamed" }).click();
    await expect(page.getByText("Department deleted.")).toBeVisible();
    await expect(page.getByLabel("Name of E2E Renamed")).toHaveCount(0);
  });
});
