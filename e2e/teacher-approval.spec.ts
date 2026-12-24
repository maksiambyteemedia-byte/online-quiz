import { expect, test } from "@playwright/test";
import { AUTH_FILE, E2E, signInAsStaff } from "./fixture";

test("an admin can also approve a waiting teacher from the user list", async ({
  page,
  browser,
}) => {
  await signInAsStaff(page, E2E.secondTeacherEmail);
  await expect(page).toHaveURL(/\/pending-approval$/);

  const admin = await browser.newContext({ storageState: AUTH_FILE.admin });
  const users = await admin.newPage();
  await users.goto(`/admin/users?q=${encodeURIComponent(E2E.secondTeacherName)}`);
  await expect(users.getByText("Waiting for approval")).toBeVisible();
  await users.getByRole("link", { name: E2E.secondTeacherName }).click();
  await users.getByRole("button", { name: "Approve teacher" }).click();
  await expect(users.getByText("Teacher approved. Now tick their classes.")).toBeVisible();
  await admin.close();

  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/teacher$/);
});
