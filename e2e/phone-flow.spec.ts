import { createServer, type Server } from "node:http";
import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { AI_STUB_PORT, AUTH_FILE, E2E, EXAM_QUESTION_PREFIX } from "./fixture";
import { signIn } from "./sign-in";

/**
 * The whole flow on phones, as the owner described it: the admin makes a course and a batch, the
 * teacher creates and publishes an exam there, the student takes it with a photo, the AI marks
 * it, the student is told, and the teacher changes the mark.
 */
const STUDENT = { email: "student12@examflow.test", name: "Hana Kim" };
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true };

let server: Server;

test.beforeAll(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      const reply = { readable: true, confident: true, marks: 3, reason: "One point is missing." };
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          id: "msg_stub",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-6",
          content: [{ type: "text", text: JSON.stringify(reply) }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(AI_STUB_PORT, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

async function phone(browser: Browser, storageState?: string): Promise<Page> {
  return (await browser.newContext({ ...PHONE, storageState })).newPage();
}

/** The page fits the phone; with E2E_SHOTS set, a picture is kept. */
async function fits(page: Page, name: string) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    `${name} is wider than the phone`,
  ).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) {
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/flow-${name}.png` });
  }
}

async function menu(page: Page, item: string) {
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: item }).click();
}

async function told(page: Page, text: string) {
  await expect(async () => {
    await page.goto("/notifications");
    await expect(page.getByText(text).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

test("admin, teacher and student do everything on a phone", async ({ browser }) => {
  test.setTimeout(240_000);
  const id = Date.now().toString(36).toUpperCase();
  const course = `Phone course ${id}`;
  const batch = `Phone batch ${id}`;
  const exam = `Phone exam ${id}`;

  // ── Admin: a course, a batch with it, and a student ──
  const admin = await phone(browser, AUTH_FILE.admin);
  await admin.goto("/admin");
  await menu(admin, "Courses");
  await expect(admin).toHaveURL(/\/admin\/subjects$/);
  await admin.getByLabel("Code").fill(`PH-${id}`);
  await admin.getByLabel("Name", { exact: true }).fill(course);
  await admin.getByRole("button", { name: "Create course" }).click();
  await expect(admin.getByText(course).first()).toBeVisible();
  await admin.goto("/admin/groups/new");
  await admin.getByLabel("Batch name").fill(batch);
  await admin.getByLabel("Code").fill(`PB-${id}`);
  await admin.getByRole("checkbox", { name: new RegExp(course) }).check();
  await admin.getByRole("button", { name: "Create batch" }).click();
  await expect(admin).toHaveURL(/\/admin\/groups\/(?!new)[^/]+$/);
  await admin.getByLabel("Add students by email").fill(STUDENT.email);
  await admin.getByRole("button", { name: "Add students" }).click();
  await expect(admin.getByRole("cell", { name: STUDENT.email }).first()).toBeVisible();
  await fits(admin, "admin-batch");

  // ── Teacher: batch → course → exam → questions → publish ──
  const teacher = await phone(browser);
  await signIn(teacher, E2E.newTeacherEmail);
  await expect(teacher).toHaveURL(/\/teacher$/);
  await menu(teacher, "Batches");
  // The home page lists the same batches: wait until it is gone.
  await expect(teacher).toHaveURL(/\/teacher\/groups$/);
  await teacher.getByRole("link", { name: `Open batch : ${batch}` }).click();
  await expect(teacher.getByText(STUDENT.email)).toBeVisible();
  await teacher.getByRole("link", { name: /Create exam/ }).click();
  await teacher.getByLabel("Title").fill(exam);
  await teacher.getByRole("radio", { name: /Written \+ MCQ/ }).check();
  const opens = await teacher.evaluate(() => {
    const at = new Date(Date.now() - 5 * 60_000);
    return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  await teacher.getByLabel("Opens").fill(opens);
  await fits(teacher, "teacher-new-exam");
  await teacher.getByRole("button", { name: "Next: write questions" }).click();
  await expect(teacher).toHaveURL(/\/edit$/);

  await teacher.getByRole("link", { name: "Add question" }).click();
  await teacher.getByLabel("Question text").fill(`${EXAM_QUESTION_PREFIX} pick the key.`);
  for (const [i, text] of ["Primary", "Red", "Blue", "Green"].entries())
    await teacher.getByLabel(`Option ${"ABCD"[i]} text`).fill(text);
  await teacher.getByRole("radio", { name: "Option A is the correct answer" }).check();
  await teacher.getByRole("textbox", { name: "Marks", exact: true }).fill("1");
  await teacher.getByRole("button", { name: "Add to exam" }).click();
  await expect(teacher).toHaveURL(/\/edit$/);
  await teacher.getByRole("link", { name: "Add question" }).click();
  await teacher.getByRole("radio", { name: /Written answer/ }).check();
  await teacher.getByLabel("Question text").fill(`${EXAM_QUESTION_PREFIX} explain a key.`);
  await teacher.getByLabel("Model answer").fill("It identifies one row.");
  await teacher.getByRole("textbox", { name: "Marks", exact: true }).fill("4");
  await teacher.getByRole("button", { name: "Add to exam" }).click();
  await expect(teacher).toHaveURL(/\/edit$/);
  await expect(teacher.getByText("Ready to publish.")).toBeVisible();
  await fits(teacher, "teacher-questions");
  await teacher.getByRole("button", { name: "Publish" }).click();
  await teacher.getByRole("button", { name: "Publish exam" }).click();
  await expect(teacher.getByText(/^Published\. Each attempt/)).toBeVisible();
  const examId = teacher.url().split("/").at(-2)!;

  // ── Student: signs in with the batch, is told, takes the exam ──
  const student = await phone(browser);
  await signIn(student, STUDENT.email, batch);
  await expect(student).toHaveURL(/\/student$/);
  await expect(student.getByRole("link", { name: new RegExp(course) })).toBeVisible();
  await told(student, exam);
  await student.goto(`/student/exams/${examId}`);
  await expect(student.getByRole("heading", { level: 1, name: exam })).toBeVisible();
  await fits(student, "student-exam");
  await student.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
  await student.getByRole("button", { name: "Start now" }).click();
  await expect(student.getByRole("heading", { name: "Question 1 of 2" })).toBeVisible();
  const attemptUrl = student.url();
  const written = student.getByLabel("Take or choose photos of your written answer");
  const status = student.getByRole("banner").getByRole("status");

  // The order is shuffled: answer whichever question is shown, then go on.
  for (const step of [1, 2]) {
    await expect(student.getByRole("heading", { name: `Question ${step} of 2` })).toBeVisible();
    if (await student.getByText("pick the key.").isVisible()) {
      await student.getByRole("radio", { name: /Primary/ }).check();
    } else {
      const buffer = await sharp({
        create: { width: 900, height: 1200, channels: 3, background: "#f5f2ea" },
      })
        .jpeg()
        .toBuffer();
      await written.setInputFiles({ name: "page.jpg", mimeType: "image/jpeg", buffer });
      await expect(student.locator('img[src^="/api/answer-photos/"]')).toHaveCount(1);

      // Signed out in the middle: the student is told, signs in again, and nothing is lost.
      await student.context().clearCookies();
      await student.getByRole("textbox").first().fill("It identifies a row.");
      await expect(student.getByText("You are signed out")).toBeVisible();
      await fits(student, "student-signed-out");
      const again = await student.context().newPage();
      await signIn(again, STUDENT.email, batch);
      await expect(again).toHaveURL(/\/student$/);
      await again.close();
      await expect(student.getByText("You are signed out")).toBeHidden({ timeout: 40_000 });
    }
    // Phones show whether the answer is saved, too.
    await expect(status).toBeVisible();
    await expect(status).toHaveText("Saved");
    await fits(student, `student-question-${step}`);
    if (step === 1) await student.getByRole("button", { name: "Next" }).click();
  }

  // A second tab that is still saving when the first one submits ends at the result as well.
  const second = await student.context().newPage();
  await second.goto(attemptUrl);
  await expect(second.getByRole("heading", { name: "Question 1 of 2" })).toBeVisible();
  await second.route("**/answers", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    await route.continue();
  });
  await student.getByRole("banner").getByRole("button", { name: "Submit" }).click();
  await fits(student, "student-submit");
  const flag = second.getByRole("button", { name: "Flag for review" });
  await flag.click();
  await second.getByRole("banner").getByRole("button", { name: "Submit" }).click();
  await student.getByRole("button", { name: "Submit now" }).click();
  await expect(student).toHaveURL(/submitted=/);
  await second.getByRole("button", { name: "Submit now" }).click();
  await expect(second).toHaveURL(/submitted=/, { timeout: 30_000 });
  await second.close();

  // ── AI mark → result ready → teacher changes it → result updated ──
  await told(student, `Result ready: ${exam}`);
  const attemptId = attemptUrl.split("/").at(-1)!;
  await student.goto(`/student/results/${attemptId}`);
  await expect(student.getByText(/4\s*\/\s*5/).first()).toBeVisible();
  await fits(student, "student-result");

  await teacher.goto(`/teacher/exams/${examId}/results`);
  await fits(teacher, "teacher-results");
  await teacher.getByRole("link", { name: /Review/ }).click();
  await expect(teacher.getByText("Marked by AI")).toBeVisible();
  const card = teacher.getByText("AI mark: 3 / 4").locator("xpath=ancestor::*[.//button][1]");
  await card.getByRole("button", { name: "Adjust marks" }).click();
  await teacher.getByLabel(/^Marks \(0/).fill("4");
  await fits(teacher, "teacher-marks");
  await teacher.getByRole("button", { name: "Save grade" }).click();
  await expect(teacher.getByText(/^Saved\. Result is final/)).toBeVisible();
  await told(student, `Result updated: ${exam}`);
  await student.goto(`/student/results/${attemptId}`);
  await expect(student.getByText(/5\s*\/\s*5/).first()).toBeVisible();

  for (const page of [admin, teacher, student]) await page.context().close();
});
