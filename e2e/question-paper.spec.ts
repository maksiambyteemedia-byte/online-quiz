import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { expectNoSeriousA11yViolations } from "./axe";
import { AI_STUB_PORT, AUTH_FILE, E2E, EXAM_QUESTION_PREFIX } from "./fixture";

/**
 * Photo of a question paper → drafts → the teacher checks and saves. A small local server stands
 * in for the Claude API (streamed replies).
 */
test.use({ storageState: AUTH_FILE.teacher });
test.describe.configure({ mode: "serial" });

const blank = {
  options: [] as string[],
  correctOptions: [] as number[],
  modelAnswer: "",
  marks: 0,
  hasPicture: false,
  unclear: "",
};
const PAPER = {
  questions: [
    {
      ...blank,
      kind: "MCQ",
      text: `${EXAM_QUESTION_PREFIX} বাংলাদেশের রাজধানী কোনটি?`,
      options: ["ঢাকা", "খুলনা", "সিলেট", "রাজশাহী"],
      correctOptions: [1],
      marks: 2,
    },
    {
      ...blank,
      kind: "MCQ",
      text: `${EXAM_QUESTION_PREFIX} which command reads rows?`,
      options: ["SELECT", "DROP"],
      unclear: "the third option",
    },
    { ...blank, kind: "WRITTEN", text: `${EXAM_QUESTION_PREFIX} explain an index.`, marks: 5 },
    { ...blank, kind: "WRITTEN", text: `${EXAM_QUESTION_PREFIX} not wanted.`, marks: 5 },
  ],
};

let server: Server;
let mode: "paper" | "empty" | "broken" = "paper";
let requests: Array<{ images: number; raw: string }> = [];

test.beforeAll(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const body = JSON.parse(raw) as {
        model: string;
        messages: Array<{ content: Array<{ type: string }> }>;
      };
      requests.push({
        images: body.messages[0]!.content.filter((b) => b.type === "image").length,
        raw,
      });
      if (mode === "broken") {
        response.statusCode = 400;
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            type: "error",
            error: { type: "invalid_request_error", message: "no" },
          }),
        );
        return;
      }
      response.setHeader("content-type", "text/event-stream");
      const send = (event: { type: string } & Record<string, unknown>) =>
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      const text = JSON.stringify(mode === "empty" ? { questions: [] } : PAPER);
      send({
        type: "message_start",
        message: {
          id: "msg_stub",
          type: "message",
          role: "assistant",
          model: body.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      });
      send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
      send({ type: "content_block_stop", index: 0 });
      send({
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 1 },
      });
      send({ type: "message_stop" });
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(AI_STUB_PORT, "127.0.0.1", resolve));
});

test.beforeEach(() => {
  mode = "paper";
  requests = [];
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

/** Makes an exam and opens its question paper page; answers the exam's id. */
async function openPaperPage(page: Page, kind: RegExp): Promise<string> {
  await page.goto("/teacher/exams/new");
  await page
    .getByRole("combobox", { name: "Course", exact: true })
    .selectOption({ label: `${E2E.subjectCode} — Database Systems` });
  await page.getByLabel("Title").fill(`E2E paper ${Date.now()}`);
  await page.getByRole("radio", { name: kind }).check();
  await page.getByRole("button", { name: "Next: write questions" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByRole("link", { name: "Upload question paper" }).click();
  await expect(page).toHaveURL(/\/questions\/paper$/);
  return page.url().split("/").at(-3)!;
}

async function addPhotos(page: Page, count: number) {
  const buffer = await sharp({
    create: { width: 900, height: 1200, channels: 3, background: "#f5f2ea" },
  })
    .jpeg()
    .toBuffer();
  await page.getByLabel("Photos of the question paper").setInputFiles(
    Array.from({ length: count }, (_, i) => ({
      name: `page-${i + 1}.jpg`,
      mimeType: "image/jpeg",
      buffer,
    })),
  );
  await expect(page.getByRole("button", { name: /^Remove page/ })).toHaveCount(count);
  await expect(page.getByRole("button", { name: "Read questions" })).toBeEnabled();
}

const question = (page: Page, text: string) =>
  expect(page.getByRole("heading", { name: `Question ${text}`, exact: true })).toBeVisible();
const read = (page: Page) => page.getByRole("button", { name: "Read questions" }).click();
const add = (page: Page) => page.getByRole("button", { name: "Add to exam" }).click();

async function checkPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  await expectNoSeriousA11yViolations(page, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  if (process.env.E2E_SHOTS) {
    await page.screenshot({
      path: `${process.env.E2E_SHOTS}/${name.replaceAll(" ", "-")}.png`,
      fullPage: true,
    });
  }
}

test("the teacher checks each question read from the paper before it is saved", async ({
  page,
}) => {
  await openPaperPage(page, /Written \+ MCQ/);
  await addPhotos(page, 2);
  await checkPhone(page, "paper photos");
  await read(page);

  // A key printed on the paper is filled in, and the teacher is asked to check it.
  await question(page, "1 of 4");
  expect(requests).toHaveLength(1);
  expect(requests[0]!.images).toBe(2);
  expect(requests[0]!.raw).not.toContain(E2E.teacherEmail);
  await expect(page.getByLabel("Question text")).toHaveValue(/বাংলাদেশের রাজধানী/);
  await expect(page.getByRole("radio", { name: "Option A is the correct answer" })).toBeChecked();
  await expect(page.getByText("The correct answer was read from the paper.")).toBeVisible();
  await checkPhone(page, "paper question");
  await add(page);

  // Without a key or marks on the paper nothing is guessed, and saving is refused.
  await question(page, "2 of 4");
  await expect(page.getByText("Hard to read: the third option")).toBeVisible();
  await add(page);
  await expect(page.getByText("Mark exactly one option as correct")).toBeVisible();
  await expect(page.getByText("Marks must be greater than 0")).toBeVisible();
  await page.getByRole("radio", { name: "Option A is the correct answer" }).check();
  await page.getByRole("textbox", { name: "Marks", exact: true }).fill("1");
  await add(page);

  await question(page, "3 of 4");
  await add(page);
  await expect(page.getByText("Write the model answer")).toBeVisible();
  await page.getByLabel("Model answer").fill("It finds rows without reading the whole table.");
  await add(page);

  await question(page, "4 of 4");
  await page.getByRole("button", { name: "Skip this question" }).click();
  await expect(page.getByText("3 of 4 added to the exam.")).toBeVisible();
  await page.getByRole("button", { name: "Back to the exam" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByText("Ready to publish.")).toBeVisible();
  for (const text of ["রাজধানী", "which command reads rows", "explain an index"]) {
    await expect(page.getByRole("listitem").filter({ hasText: text })).toBeVisible();
  }
  await expect(page.getByText("not wanted")).toHaveCount(0);
});

test("written questions are left out of an MCQ exam", async ({ page }) => {
  await openPaperPage(page, /MCQ only/);
  await addPhotos(page, 1);
  await read(page);
  await question(page, "1 of 2");
  await expect(page.getByText("2 written questions were left out")).toBeVisible();
});

test("a paper that cannot be read says so and keeps the photos", async ({ page }) => {
  const examId = await openPaperPage(page, /MCQ only/);
  await addPhotos(page, 1);
  mode = "broken";
  await read(page);
  await expect(page.getByText("The AI could not read this paper now.")).toBeVisible();
  mode = "empty";
  await read(page);
  await expect(page.getByText("No questions were found.")).toBeVisible();
  mode = "paper";
  await read(page);
  await question(page, "1 of 2");

  // Someone else's photo or a stranger's request gets nothing.
  const url = `/api/exams/${examId}/paper-draft`;
  const headers = { origin: new URL(page.url()).origin };
  const calls = requests.length;
  const missing = await page.request.post(url, { headers, data: { imageIds: ["nope"] } });
  expect(missing.status()).toBe(404);
  const student = await page.context().browser()!.newContext({ storageState: AUTH_FILE.student });
  const refused = await student.request.post(new URL(url, page.url()).href, {
    headers,
    data: { imageIds: ["nope"] },
  });
  expect(refused.status()).toBe(403);
  await student.close();
  expect(requests).toHaveLength(calls);
});
