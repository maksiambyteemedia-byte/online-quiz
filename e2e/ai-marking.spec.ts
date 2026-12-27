import { createServer, type Server } from "node:http";
import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { expectNoSeriousA11yViolations } from "./axe";
import { AI_STUB_PORT, AUTH_FILE, E2E, readFixture } from "./fixture";

/**
 * AI marking of written answers, from submitting to the teacher's page. A small local server
 * stands in for the Claude API and decides by the word the student typed.
 */
test.describe.configure({ mode: "serial" });

type Received = { model: string; raw: string; images: number };
const received: Received[] = [];
let server: Server;

function reply(text: string) {
  if (text.includes("BLURRED")) {
    return { readable: false, confident: false, marks: 0, reason: "The photo is too blurred." };
  }
  if (text.includes("UNSURE")) {
    return { readable: true, confident: false, marks: 2, reason: "This could mean two things." };
  }
  return {
    readable: true,
    confident: true,
    marks: 3.5,
    reason: "Clear, but one point is missing.",
  };
}

test.beforeAll(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const body = JSON.parse(raw) as {
        model: string;
        messages: Array<{ content: Array<{ type: string; text?: string }> }>;
      };
      const blocks = body.messages[0]!.content;
      const text = blocks.at(-1)?.text ?? "";
      received.push({
        model: body.model,
        raw,
        images: blocks.filter((b) => b.type === "image").length,
      });
      response.setHeader("content-type", "application/json");
      if (text.includes("BROKEN")) {
        response.statusCode = 400;
        response.end(
          JSON.stringify({
            type: "error",
            error: { type: "invalid_request_error", message: "no" },
          }),
        );
        return;
      }
      const send = () =>
        response.end(
          JSON.stringify({
            id: "msg_stub",
            type: "message",
            role: "assistant",
            model: body.model,
            content: [{ type: "text", text: JSON.stringify(reply(text)) }],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
        );
      if (text.includes("SLOW")) setTimeout(send, 12_000);
      else send();
    });
  });
  await new Promise<void>((resolve) => server.listen(AI_STUB_PORT, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

/** The student takes the exam once and submits; returns the attempt's id. */
async function submitAnswer(browser: Browser, typed: string, photo = false): Promise<string> {
  const { ai } = readFixture();
  const context = await browser.newContext({ storageState: AUTH_FILE.student });
  const page = await context.newPage();
  await page.goto(`/student/exams/${ai.examId}`);
  await page.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
  await page.getByRole("button", { name: "Start now" }).click();
  await expect(page.getByText(ai.stem)).toBeVisible();
  await page.getByRole("textbox").first().fill(typed);
  if (photo) {
    const buffer = await sharp({
      create: { width: 900, height: 1200, channels: 3, background: "#f5f2ea" },
    })
      .jpeg()
      .toBuffer();
    await page
      .getByLabel("Take or choose photos of your written answer")
      .setInputFiles({ name: "page.jpg", mimeType: "image/jpeg", buffer });
    await expect(page.locator('img[src^="/api/answer-photos/"]')).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await page.getByRole("button", { name: "Submit now" }).click();
  await page.waitForURL(/submitted=/);
  const attemptId = new URL(page.url()).searchParams.get("submitted")!;
  await context.close();
  return attemptId;
}

async function teacherPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: AUTH_FILE.teacher });
  return context.newPage();
}

/** Marking happens after the response, so the page is reloaded until it shows. */
async function openReview(page: Page, attemptId: string, text: string | RegExp) {
  await expect(async () => {
    await page.goto(`/teacher/exams/${readFixture().ai.examId}/results/${attemptId}`);
    await expect(page.getByText(text).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** How often the student was told this. Notices are made after the response, so callers poll. */
async function notices(browser: Browser, title: string): Promise<number> {
  const context = await browser.newContext({ storageState: AUTH_FILE.student });
  const page = await context.newPage();
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  const count = await page.getByText(`${title}: ${readFixture().ai.examTitle}`).count();
  await context.close();
  return count;
}

test("the AI marks a clear answer, says why, and the teacher can change it", async ({
  browser,
}) => {
  const attemptId = await submitAnswer(browser, "A CLEAR answer", true);
  const page = await teacherPage(browser);
  await openReview(page, attemptId, "Marked by AI");
  await expect(page.getByText("AI mark: 3.5 / 5")).toBeVisible();
  await expect(page.getByText("Clear, but one point is missing.")).toBeVisible();
  await expectNoSeriousA11yViolations(page, "attempt marked by AI");

  // The result was published without the teacher doing anything.
  await expect.poll(() => notices(browser, "Result ready")).toBe(1);
  expect(await notices(browser, "Result updated")).toBe(0);

  // Nothing is left for the teacher, so they are not told.
  const inbox = await teacherPage(browser);
  await inbox.goto("/notifications");
  await expect(inbox.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  await expect(inbox.getByText(`Answers to mark: ${readFixture().ai.examTitle}`)).toHaveCount(0);

  // One request, with the photo, and nothing that says who the student is.
  expect(received).toHaveLength(1);
  expect(received[0]!.images).toBeGreaterThanOrEqual(1);
  expect(received[0]!.raw).not.toContain(E2E.studentEmail);
  expect(received[0]!.raw).not.toContain("E2E Student");

  // While the exam is open the student gets the mark, but not the reason: it gives answers away.
  const student = await browser.newContext({ storageState: AUTH_FILE.student });
  const result = await student.newPage();
  await result.goto(`/student/results/${attemptId}`);
  await expect(result.getByText(/3\.5\s*\/\s*5/).first()).toBeVisible();
  await expect(result.getByText("one point is missing")).toHaveCount(0);

  await page.getByRole("button", { name: "Adjust marks" }).click();
  await page.getByLabel(/^Marks \(0/).fill("4.5");
  await page.getByRole("button", { name: "Save grade" }).click();
  await expect(page.getByText(/Graded by/)).toBeVisible();
  await expect(page.getByText("AI mark: 3.5 / 5")).toBeVisible();
  await result.reload();
  await expect(result.getByText(/4\.5\s*\/\s*5/).first()).toBeVisible();
  // A changed mark is announced once; saving the same mark again is not news.
  await expect.poll(() => notices(browser, "Result updated")).toBe(1);
  await page.getByRole("button", { name: "Adjust marks" }).click();
  await page.getByRole("button", { name: "Save grade" }).click();
  await expect(page.getByText(/^Saved\. Result is final/).last()).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(await notices(browser, "Result updated")).toBe(1);
  expect(await notices(browser, "Result ready")).toBe(1);
});

for (const [word, notice] of [
  ["BLURRED", /could not read this answer/],
  ["UNSURE", /was not sure about this answer/],
  ["BROKEN", /did not work for this answer/],
] as const) {
  test(`an answer the AI cannot mark (${word}) goes to the teacher, not to zero`, async ({
    browser,
  }) => {
    const before = await notices(browser, "Result ready");
    const attemptId = await submitAnswer(browser, `An answer: ${word}`);
    const page = await teacherPage(browser);
    await openReview(page, attemptId, notice);
    await expect(page.getByText("Marked by AI")).toHaveCount(0);

    const student = await browser.newContext({ storageState: AUTH_FILE.student });
    const result = await student.newPage();
    await result.goto(`/student/results/${attemptId}`);
    await expect(result.getByText(/waiting for marking/i).first()).toBeVisible();
    await expect(result.getByText(/not passed/i)).toHaveCount(0);

    expect(await notices(browser, "Result ready")).toBe(before);

    // The teacher is told, once an hour at most however many answers wait.
    await expect(async () => {
      await page.goto("/notifications");
      const told = page.getByText(`Answers to mark: ${readFixture().ai.examTitle}`);
      await expect(told.first()).toBeVisible({ timeout: 2_000 });
      // Two only if the hour changed during the run.
      expect(await told.count()).toBeLessThanOrEqual(2);
    }).toPass({ timeout: 20_000 });

    // It waits under Grading with the reason, and the teacher's mark finishes it.
    await page.goto(`/teacher/grading?exam=${readFixture().ai.examId}`);
    await expect(page.getByText(notice)).toBeVisible();
    if (word === "UNSURE") await expect(page.getByText("AI suggestion: 2 / 5")).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    await expectNoSeriousA11yViolations(page, `grading a flagged answer (${word})`);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    if (process.env.E2E_SHOTS) {
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/${word}.png`, fullPage: true });
    }
    await page.getByLabel(/^Marks \(0/).fill("1");
    await page.getByRole("button", { name: "Save grade" }).click();
    await expect(page.getByText("Nothing to grade")).toBeVisible();
    await expect.poll(() => notices(browser, "Result ready")).toBe(before + 1);
  });
}

test("a teacher's mark wins over an AI mark that arrives later", async ({ browser }) => {
  const attemptId = await submitAnswer(browser, "A SLOW answer");
  const page = await teacherPage(browser);
  await openReview(page, attemptId, /The AI is marking this answer/);
  const calls = received.length;
  await page.getByLabel(/^Marks \(0/).fill("2");
  await page.getByRole("button", { name: "Save grade" }).click();
  await expect(page.getByText(/Graded by/)).toBeVisible();
  await page.waitForTimeout(13_000);
  await page.reload();
  await expect(page.getByText(/Graded by/)).toBeVisible();
  await expect(page.getByText("Marked by AI")).toHaveCount(0);
  // Opening the page several times never asked the AI twice for the same answer.
  expect(received).toHaveLength(calls);
});
