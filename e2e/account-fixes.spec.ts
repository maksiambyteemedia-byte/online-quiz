import { expect, test } from "@playwright/test";
import { AUTH_FILE, E2E, demoPassword } from "./fixture";
import { signIn } from "./sign-in";

test("resetting the password of an unconfirmed teacher account tells the admins", async ({
  page,
  browser,
}) => {
  await page.goto(`/reset-password?token=${E2E.unconfirmedTeacherToken}`);
  await page.getByLabel("New password", { exact: true }).fill(demoPassword());
  await page.getByLabel("Confirm new password").fill(demoPassword());
  await page.locator('button[type="submit"]').click();
  await expect(page.getByText(/An administrator must approve your teacher account/)).toBeVisible();

  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  const notices = await admin.newPage();
  // Written just after the reply.
  await expect(async () => {
    await notices.goto("/notifications");
    await expect(notices.getByText("New teacher: E2E Unconfirmed Teacher").first()).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 20_000 });
  await admin.close();
});

test("a waiting teacher whom an admin makes a student can sign in", async ({ page, browser }) => {
  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  const users = await admin.newPage();
  await users.goto(`/admin/users?q=${encodeURIComponent("E2E Wrong Role")}`);
  await users.getByRole("link", { name: "E2E Wrong Role" }).click();
  // The list has a "Role" filter too: wait for the account's own page.
  await expect(users.getByRole("heading", { name: "E2E Wrong Role" })).toBeVisible();
  await users
    .getByRole("combobox", { name: "Role", exact: true })
    .selectOption({ label: "Student" });
  await users.getByRole("button", { name: "Change role" }).click();
  await users.getByRole("alertdialog").getByRole("button", { name: "Change role" }).click();
  await expect(users.getByText(/Role changed to Student/)).toBeVisible();
  await admin.close();

  await signIn(page, E2E.wrongRoleEmail, "E2E unknown 99");
  await expect(page).toHaveURL(/\/student\/details$/);
});
