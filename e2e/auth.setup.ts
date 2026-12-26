import { expect, test as setup } from "@playwright/test";
import { AUTH_FILE, E2E } from "./fixture";
import { signIn } from "./sign-in";

/** Signs in once per role and saves the session, so specs do not hit the login rate limit. */
const ACCOUNTS = [
  { role: "student", email: E2E.studentEmail, home: /\/student$/, batch: "E2E join batch" },
  { role: "teacher", email: E2E.teacherEmail, home: /\/teacher$/, batch: undefined },
  { role: "admin", email: E2E.adminEmail, home: /\/admin$/, batch: undefined },
] as const;

for (const account of ACCOUNTS) {
  setup(`sign in as ${account.role}`, async ({ page }) => {
    await signIn(page, account.email, account.batch);
    await expect(page).toHaveURL(account.home);
    await page.context().storageState({ path: AUTH_FILE[account.role] });
  });
}
