import { expect, test, type Page } from "@playwright/test";
import { AUTH_FILE, EXPLANATION, readFixture } from "./fixture";

/** What happens to an attempt that is open while something else changes. */
test.describe.configure({ mode: "serial" });
test.use({ storageState: AUTH_FILE.student });

async function start(page: Page, examId: string) {
  await page.goto(`/student/exams/${examId}`);
  await page.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
  await page.getByRole("button", { name: "Start now" }).click();
  await expect(page.getByRole("heading", { name: /Question 1 of/ })).toBeVisible();
}

const option = (page: Page, n: number) => page.locator("article").getByRole("radio").nth(n);
const saved = (page: Page) => page.waitForResponse((r) => r.url().endsWith("/answers") && r.ok());

test("an older tab is told when its answer lost to a newer one", async ({ page, context }) => {
  await start(page, readFixture().tabsExamId);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole("heading", { name: /Question 1 of/ })).toBeVisible();

  const first = saved(other);
  await option(other, 1).check();
  await first;

  await option(page, 0).check();
  await expect(page.getByText(/changed in another tab or device/)).toBeVisible();
  await expect(option(page, 1)).toBeChecked();

  // Choosing again after seeing the stored answer replaces it.
  const again = saved(page);
  await option(page, 0).check();
  await again;
  await page.reload();
  await expect(option(page, 0)).toBeChecked();
});

test("extending the exam reaches a student who is inside it", async ({ page, browser }) => {
  const { extendExamId } = readFixture();
  await start(page, extendExamId);

  const teacher = await browser.newContext({ storageState: AUTH_FILE.teacher });
  const edit = await teacher.newPage();
  await edit.goto(`/teacher/exams/${extendExamId}/edit`);
  const closes = edit.getByLabel(/^Closes/);
  const current = new Date(await closes.inputValue());
  const later = new Date(
    current.getTime() + 2 * 60 * 60_000 - current.getTimezoneOffset() * 60_000,
  );
  await closes.fill(later.toISOString().slice(0, 16));
  await edit.getByRole("button", { name: "Save settings" }).click();
  await expect(edit.getByText(/saved|updated/i).first()).toBeVisible();
  await teacher.close();

  await option(page, 0).check();
  await expect(page.getByText("The exam time has been extended.")).toBeVisible();
});

test.describe("teacher", () => {
  test.use({ storageState: AUTH_FILE.teacher });

  test("is warned before reopening an exam whose answers were shown", async ({ page }) => {
    await page.goto(`/teacher/exams/${readFixture().closedExamId}/edit`);
    await expect(page.getByText(/students may have seen the correct answers/)).toBeVisible();
  });
});

test("a student never gets the correct answers, not even of an older exam that closed", async ({
  page,
  browser,
}) => {
  const { closedExamId, closedAttemptId } = readFixture();
  const response = await page.goto(`/student/results/${closedAttemptId}`);
  await expect(page.getByRole("heading", { name: "Question 1", exact: true })).toBeVisible();
  await expect(page.getByText("Correct", { exact: true })).toHaveCount(0);
  await expect(page.getByText(EXPLANATION)).toHaveCount(0);
  // Nor hidden in what the server sends.
  const html = await response!.text();
  expect(html).not.toContain(EXPLANATION);
  expect(html).not.toMatch(/isCorrect|\\?"correct\\?":/);

  // The teacher still sees both.
  const teacher = await browser.newContext({ storageState: AUTH_FILE.teacher });
  const review = await teacher.newPage();
  await review.goto(`/teacher/exams/${closedExamId}/results/${closedAttemptId}`);
  await expect(review.getByText("Correct", { exact: true }).first()).toBeVisible();
  await expect(review.getByText(EXPLANATION)).toBeVisible();
  await teacher.close();
});
