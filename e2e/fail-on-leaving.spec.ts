import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, readFixture } from "./fixture";

/**
 * An exam whose teacher chose that leaving it a second time is a fail. Its pass mark is 0, so
 * without that rule every result would read "Passed".
 */
const shots = process.env.E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};

const show = (page: Page, state: "hidden" | "visible") =>
  page.evaluate((s) => {
    Object.defineProperty(document, "visibilityState", { value: s, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

const leaveReply = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith("/events") && r.request().method() === "POST");

test("leaving a second time is a fail; reopening takes the fail away", async ({ browser }) => {
  const { failExamId } = readFixture();
  const student = await (await browser.newContext({ storageState: AUTH_FILE.student })).newPage();
  const teacher = await (await browser.newContext({ storageState: AUTH_FILE.teacher })).newPage();

  // The student is told before starting, and again in the warning.
  await student.goto(`/student/exams/${failExamId}`);
  await expect(student.getByText(/submitted and closed and you fail it/)).toBeVisible();
  await student.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
  await expect(student.getByRole("dialog").getByText(/and you fail it/)).toBeVisible();
  await student.getByRole("button", { name: "Start now" }).click();
  await expect(student.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
  const attemptId = student.url().split("/").at(-1)!;
  let reply = leaveReply(student);
  await show(student, "hidden");
  expect(await (await reply).json()).toEqual({ leaveCount: 1, closed: false });
  await show(student, "visible");
  await expect(student.getByText(/closed at once and you fail it\. Your answers/)).toBeVisible();
  await student.getByRole("button", { name: "Back to the exam" }).click();
  await student.waitForTimeout(3_500);
  reply = leaveReply(student);
  await show(student, "hidden");
  expect(await (await reply).json()).toEqual({ leaveCount: 2, closed: true });
  await expect(student).toHaveURL(/submitted=/);
  await expect(student.getByText(/This exam counts as failed/)).toBeVisible();

  // The teacher sees it in the list, the file and the attempt, next to the marks.
  await teacher.goto(`/teacher/exams/${failExamId}/results`);
  await expect(teacher.getByText("Fail: left the exam")).toBeVisible();
  const csv = await teacher.request.get(`/api/exams/${failExamId}/results/export?format=csv`);
  expect(await csv.text()).toContain("fail: left the exam");
  await teacher.goto(`/teacher/exams/${failExamId}/results/${attemptId}`);
  await expect(teacher.getByText("Fail: left the exam")).toBeVisible();
  await expect(teacher.getByText(/closes the exam and the student fails it/)).toBeVisible();
  await expect(teacher.getByText("Passed", { exact: true })).toHaveCount(0);
  await expectNoSeriousA11yViolations(teacher, "attempt failed for leaving");
  await shot(teacher, "fail-teacher");

  await teacher.getByRole("button", { name: "Reopen exam" }).click();
  await teacher.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(teacher.getByText("Reopened: waiting for the student")).toBeVisible();
  await student.goto(`/student/exams/${failExamId}`);
  await student.getByRole("button", { name: "Continue exam" }).click();
  await student.getByRole("button", { name: "Continue now" }).click();
  await student.getByRole("banner").getByRole("button", { name: "Submit" }).click();
  await student.getByRole("button", { name: "Submit now" }).click();
  await student.getByRole("link", { name: "See your result" }).click();
  await expect(student.getByText("Passed", { exact: true })).toBeVisible();
  await expect(student.getByText("Fail: left the exam")).toHaveCount(0);
  await student.context().close();
  await teacher.context().close();
});

test.describe("student", () => {
  test.use({ storageState: AUTH_FILE.student, viewport: { width: 390, height: 844 } });

  test("reads the fail and the marks once the exam is over", async ({ page }) => {
    const { failedAttemptId } = readFixture();
    await page.goto(`/student/results/${failedAttemptId}`);
    await expect(page.getByText("Fail: left the exam")).toBeVisible();
    await expect(page.getByText("Passed", { exact: true })).toHaveCount(0);
    await expect(page.getByText(/closed because you left the exam/)).toBeVisible();
    await expectNoSeriousA11yViolations(page, "result failed for leaving");
    await shot(page, "fail-student");
    expect((await page.request.get(`/api/results/${failedAttemptId}/pdf`)).status()).toBe(200);
  });
});

test.describe("teacher", () => {
  test.use({ storageState: AUTH_FILE.teacher, viewport: { width: 390, height: 844 } });

  test("chooses it in the settings; it is off unless chosen", async ({ page }) => {
    const { draftExamId } = readFixture();
    await page.goto(`/teacher/exams/${draftExamId}/edit`);
    const leave = page.getByRole("checkbox", { name: /^Leaving the exam/ });
    const fail = page.getByRole("checkbox", { name: /^Fail a student/ });
    const more = page.getByText("More settings (optional)");
    await more.click();
    await leave.uncheck();
    await expect(fail).toHaveCount(0);
    await leave.check();
    await expect(fail).not.toBeChecked();
    await fail.check();
    await shot(page, "fail-settings");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved.")).toBeVisible();
    await page.goto(`/teacher/exams/${draftExamId}`);
    await expect(page.getByText("One warning, then closed and failed")).toBeVisible();

    // Without closing there is nothing to fail for.
    await page.goto(`/teacher/exams/${draftExamId}/edit`);
    await more.click();
    await expect(fail).toBeChecked();
    await leave.uncheck();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved.")).toBeVisible();
    await page.reload();
    await more.click();
    await leave.check();
    await expect(fail).not.toBeChecked();
  });
});
