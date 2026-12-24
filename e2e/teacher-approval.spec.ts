import { expect, test, type Page } from "@playwright/test";
import { AUTH_FILE, E2E, demoPassword } from "./fixture";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E.pendingTeacherEmail);
  await page.getByLabel("Password", { exact: true }).fill(demoPassword());
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a new teacher cannot sign in until an admin approves", async ({ page, browser }) => {
  await signIn(page);
  await expect(page.getByText(/waiting for an administrator to approve/)).toBeVisible();
  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/login/);

  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  const users = await admin.newPage();
  await users.goto(`/admin/users?q=${encodeURIComponent("E2E Pending")}`);
  await users.getByRole("link", { name: "E2E Pending Teacher" }).click();
  await users.getByRole("button", { name: "Approve teacher" }).click();
  await expect(users.getByText("Teacher approved. Now tick their classes.")).toBeVisible();
  await admin.close();

  await signIn(page);
  await expect(page).toHaveURL(/\/teacher/);
});
