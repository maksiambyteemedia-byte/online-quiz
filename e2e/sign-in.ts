import type { Page } from "@playwright/test";
import { demoPassword } from "./fixture";

/** Fills in and sends the sign-in form. Students choose a batch; teachers and admins have none. */
export async function signIn(page: Page, email: string, batch?: string) {
  await page.goto("/login");
  if (batch) await page.getByLabel("Batch", { exact: true }).selectOption({ label: batch });
  else await page.getByRole("radio", { name: "Teacher or admin" }).check();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(demoPassword());
  await page.getByRole("button", { name: "Sign in" }).click();
}
