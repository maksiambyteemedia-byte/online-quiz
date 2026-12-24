import { expect, test, type Page } from "@playwright/test";
import { AUTH_FILE, readFixture } from "./fixture";

/** Answers that cannot be saved must never be thrown away by submitting. */
test.describe.configure({ mode: "serial" });
test.use({ storageState: AUTH_FILE.student });

const SAVE_URL = "**/api/attempts/*/answers";

/** Starts the exam, cuts off saving, ticks an answer and returns its local storage key. */
async function answerWithoutSaving(page: Page) {
  await page.goto(`/student/exams/${readFixture().offlineExamId}`);
  await page.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
  await page.getByRole("button", { name: "Start now" }).click();
  await expect(page.getByRole("heading", { name: /Question 1 of/ })).toBeVisible();
  await page.route(SAVE_URL, (route) => route.abort());
  await page.locator("article").getByRole("radio").first().check();
  return `examflow.attempt.${new URL(page.url()).pathname.split("/").pop()}`;
}

const localCopy = (page: Page, key: string) =>
  page.evaluate((k) => window.localStorage.getItem(k), key);

test("submit waits until the answers are saved", async ({ page }) => {
  const key = await answerWithoutSaving(page);
  await page.getByRole("banner").getByRole("button", { name: "Submit" }).click();
  await page.getByRole("button", { name: "Submit now" }).click();

  await expect(page.getByText(/Not submitted: your latest answers/)).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(/\/attempt\//);
  expect(await localCopy(page, key)).not.toBeNull();

  // Back online: the dialog is still open, and submitting again saves the answers first.
  await page.unroute(SAVE_URL);
  await page.getByRole("button", { name: "Submit now" }).click();
  await expect(page).toHaveURL(/\?submitted=/, { timeout: 30_000 });
  expect(await localCopy(page, key)).toBeNull();
});

test("time-up keeps the local copy of answers that never arrived", async ({ page }) => {
  test.setTimeout(150_000);
  const key = await answerWithoutSaving(page);
  await expect(page).toHaveURL(/\?submitted=/, { timeout: 100_000 });
  await expect(page.getByText(/did not reach the server before time ran out/)).toBeVisible();
  expect(await localCopy(page, key)).not.toBeNull();
});
