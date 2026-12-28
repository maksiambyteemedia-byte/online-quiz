import type { Page } from "@playwright/test";
import { demoPassword } from "./fixture";

/** Fills in and sends the sign-in form: a student ID and a batch, or a teacher's or admin's email. */
export async function signIn(page: Page, login: string, batch?: string) {
  await page.goto("/login");
  if (batch) await page.getByLabel("Batch", { exact: true }).fill(batch);
  else await page.getByRole("radio", { name: "Teacher or admin" }).check();
  await page.getByLabel(batch ? "Student ID" : "Email", { exact: true }).fill(login);
  await page.getByLabel("Password", { exact: true }).fill(demoPassword());
  await page.getByRole("button", { name: "Sign in" }).click();
}
