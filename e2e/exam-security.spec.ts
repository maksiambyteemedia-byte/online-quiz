import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, readFixture } from "./fixture";

/**
 * Leaving an exam with "one warning, then closed": the first time warns, the second time the
 * server submits and closes it, even when the student never comes back to the page.
 */
test.describe.configure({ mode: "serial" });

/** What the browser reports when another tab or app is opened, or this one again. */
const show = (page: Page, state: "hidden" | "visible") =>
  page.evaluate((s) => {
    Object.defineProperty(document, "visibilityState", { value: s, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

const leaveReply = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith("/events") && r.request().method() === "POST");

let attemptId = "";

test.describe("student", () => {
  test.use({ storageState: AUTH_FILE.student });

  test("is warned once; the second time the exam is closed", async ({ page, context }) => {
    const { secureExamId } = readFixture();
    await page.goto(`/student/exams/${secureExamId}`);
    await expect(page.getByText(/if you leave it a second time/)).toBeVisible();
    await page.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
    await expect(page.getByText(/second time your exam is submitted and closed/)).toBeVisible();
    await page.getByRole("button", { name: "Start now" }).click();
    await expect(page.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
    attemptId = page.url().split("/").at(-1)!;

    // Losing the internet and reloading are not leaving.
    let reports = 0;
    page.on("request", (r) => {
      if (r.url().endsWith("/events")) reports += 1;
    });
    await context.setOffline(true);
    await page.waitForTimeout(1_000);
    await context.setOffline(false);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(reports).toBe(0);

    // First time: the server hears of it while the student is still away.
    let reply = leaveReply(page);
    await show(page, "hidden");
    expect(await (await reply).json()).toEqual({ leaveCount: 1, closed: false });
    reply = leaveReply(page);
    await show(page, "visible");
    expect(await (await reply).json()).toEqual({ leaveCount: 1, closed: false });
    await expect(page.getByText("This is your only warning.")).toBeVisible();
    await expectNoSeriousA11yViolations(page, "leave warning");
    // Another signal of the same departure does not count again.
    reply = leaveReply(page);
    await show(page, "hidden");
    await show(page, "visible");
    expect(await (await reply).json()).toEqual({ leaveCount: 1, closed: false });
    await page.getByRole("button", { name: "Back to the exam" }).click();
    await page.waitForTimeout(3_500);

    // Second time, right after answering and without coming back: closed, with that answer.
    reply = leaveReply(page);
    await page.locator("article").getByRole("radio").first().check();
    await show(page, "hidden");
    expect(await (await reply).json()).toEqual({ leaveCount: 2, closed: true });
    const state = await page.request.get(`/api/attempts/${attemptId}/state`);
    expect(((await state.json()) as { status: string }).status).toBe("SUBMITTED");

    await expect(page).toHaveURL(/submitted=/);
    await expect(page.getByText(/You left the exam a second time/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Start (exam|attempt)/ })).toHaveCount(0);
    await expect(page.getByText(/Talk to your teacher/)).toBeVisible();
    await expectNoSeriousA11yViolations(page, "exam closed for leaving");

    // Nothing can be changed or started any more, and the marks wait for the end of the window.
    const origin = new URL(page.url()).origin;
    const late = await page.request.post(`/api/attempts/${attemptId}/events`, {
      headers: { Origin: origin },
      data: {
        events: [
          { type: "TAB_HIDDEN", leaveId: "late-0001", occurredAt: new Date().toISOString() },
        ],
      },
    });
    expect(late.status()).toBe(409);
    await page.goto(`/attempt/${attemptId}`);
    await expect(page).not.toHaveURL(/\/attempt\//);
    await page.goto(`/student/results/${attemptId}`);
    await expect(page.getByText(/closed because you left the exam/)).toBeVisible();
    await expect(page.getByText(/not released/i).first()).toBeVisible();
    expect((await page.request.get(`/api/results/${attemptId}/pdf`)).status()).toBe(404);
  });
});

test.describe("fullscreen", () => {
  test.use({ storageState: AUTH_FILE.student });

  test("leaving it is a warning, and one departure counts once", async ({ page }) => {
    const { fullscreenExamId } = readFixture();
    await page.goto(`/student/exams/${fullscreenExamId}`);
    await page.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
    await page.getByRole("button", { name: "Start now" }).click();
    await expect(page.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);

    // Switching app on a phone ends fullscreen and hides the page: one departure.
    const reply = leaveReply(page);
    await page.evaluate(() => document.exitFullscreen());
    await show(page, "hidden");
    expect(await (await reply).json()).toEqual({ leaveCount: 1, closed: false });
    const again = leaveReply(page);
    await show(page, "visible");
    expect(await (await again).json()).toEqual({ leaveCount: 1, closed: false });
    await expect(page.getByText("This is your only warning.")).toBeVisible();
    await page.getByRole("button", { name: "Back to fullscreen" }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);

    // A reload ends fullscreen too, but only asks for it again.
    await page.reload();
    await page.getByRole("button", { name: "Continue in fullscreen" }).click();
    await expect(page.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
    await page.getByRole("banner").getByRole("button", { name: "Submit" }).click();
    await page.getByRole("button", { name: "Submit now" }).click();
    await expect(page).toHaveURL(/submitted=/);
    await expect(page.getByText(/You left the exam a second time/)).toHaveCount(0);
  });
});

test.describe("teacher", () => {
  test.use({ storageState: AUTH_FILE.teacher });

  test("sees why it was closed; new exams have the rule on", async ({ page }) => {
    const { secureExamId } = readFixture();
    await page.goto(`/teacher/exams/${secureExamId}/results/${attemptId}`);
    await expect(page.getByText("Closed: left the exam a second time")).toBeVisible();
    await expect(page.getByText("Integrity events (2)")).toBeVisible();
    // The answer given right before leaving is there.
    await expect(page.getByText("No answer", { exact: true })).toHaveCount(0);

    // The log: when, for how long, and what followed.
    const log = page.getByRole("list", { name: "Integrity log" }).getByRole("listitem");
    await expect(log).toHaveCount(3);
    await expect(log.nth(0)).toContainText("Warning");
    await expect(log.nth(0)).toContainText(/\d{1,2}:\d{2}:\d{2}/);
    await expect(log.nth(1)).toContainText("2nd time");
    await expect(log.nth(2)).toContainText("Exam submitted and closed");
    await expectNoSeriousA11yViolations(page, "closed attempt review");

    await page.goto("/teacher/exams/new");
    await page.getByText("More settings (optional)").click();
    await expect(page.getByRole("checkbox", { name: /runs in fullscreen/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Leaving the exam/ })).toBeChecked();
  });
});

test.describe("reopening", () => {
  test("the teacher reopens it; the student continues with the time that was left", async ({
    browser,
  }) => {
    const { secureExamId } = readFixture();
    const teacher = await (await browser.newContext({ storageState: AUTH_FILE.teacher })).newPage();
    const student = await (await browser.newContext({ storageState: AUTH_FILE.student })).newPage();
    const review = `/teacher/exams/${secureExamId}/results/${attemptId}`;

    await teacher.goto(review);
    await teacher.getByRole("button", { name: "Reopen exam" }).click();
    await expect(teacher.getByText(/They get one new warning/)).toBeVisible();
    await expectNoSeriousA11yViolations(teacher, "reopen dialog");
    await teacher.getByRole("button", { name: "Reopen", exact: true }).click();
    await expect(teacher.getByText(/^Reopened with 2\d min .* left/)).toBeVisible();
    await expect(teacher.getByText("Reopened: waiting for the student")).toBeVisible();
    await expect(teacher.getByRole("button", { name: "Reopen exam" })).toHaveCount(0);

    // The student is told. The exam opens only from its page, and the clock waits until then.
    await expect(async () => {
      await student.goto("/notifications");
      await expect(student.getByText(/^Exam reopened: /).first()).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await student.goto(`/attempt/${attemptId}`);
    await expect(student).toHaveURL(new RegExp(`/student/exams/${secureExamId}`));
    const note = student.getByText(/Your teacher reopened your exam/).locator("..");
    const left = await note.innerText();
    await student.waitForTimeout(3_000);
    await student.reload();
    expect(await note.innerText()).toBe(left);
    await expectNoSeriousA11yViolations(student, "reopened exam");
    await student.getByRole("button", { name: "Continue exam" }).click();
    await student.getByRole("button", { name: "Continue now" }).click();
    await expect(student.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
    const [, minutes, seconds] = /(\d+) min (\d+) s/.exec(left)!;
    const [m, s] = (await student.getByRole("timer").innerText()).split(":").map(Number);
    const lost = Number(minutes) * 60 + Number(seconds) - (m! * 60 + s!);
    expect(lost).toBeGreaterThanOrEqual(-1);
    expect(lost).toBeLessThan(15);
    // The answer from before is there, and one new warning.
    await expect(student.locator("article").getByRole("radio").first()).toBeChecked();
    const reply = leaveReply(student);
    await show(student, "hidden");
    expect(await (await reply).json()).toEqual({ leaveCount: 1, closed: false });
    await show(student, "visible");
    await student.getByRole("button", { name: "Back to the exam" }).click();
    await student.getByRole("banner").getByRole("button", { name: "Submit" }).click();
    await student.getByRole("button", { name: "Submit now" }).click();
    await expect(student).toHaveURL(/submitted=/);
    await expect(student.getByRole("link", { name: "See your result" })).toBeVisible();

    await teacher.goto(review);
    await expect(teacher.getByText("Submitted by the student")).toBeVisible();
    await expect(teacher.getByText("Reopened by the teacher")).toBeVisible();
    await expect(teacher.getByText("Integrity events (3)")).toBeVisible();
    await expect(teacher.getByRole("button", { name: "Reopen exam" })).toHaveCount(0);
    await teacher.context().close();
    await student.context().close();
  });
});
