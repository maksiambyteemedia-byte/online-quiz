import { expect, test } from "@playwright/test";
import { AUTH_FILE, E2E } from "./fixture";
import { signIn } from "./sign-in";

test("a new teacher cannot sign in until an admin approves", async ({ page, browser }) => {
  await signIn(page, E2E.pendingTeacherEmail);
  await expect(page.getByText(/waiting for an administrator to approve/)).toBeVisible();
  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/login/);

  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  const users = await admin.newPage();
  await users.goto(`/admin/users?q=${encodeURIComponent("E2E Pending")}`);
  await users.getByRole("link", { name: "E2E Pending Teacher" }).click();
  await users.getByRole("button", { name: "Approve teacher" }).click();
  await expect(users.getByText("Teacher approved. They can sign in now.")).toBeVisible();
  await admin.close();

  await signIn(page, E2E.pendingTeacherEmail);
  await expect(page).toHaveURL(/\/teacher/);
});
