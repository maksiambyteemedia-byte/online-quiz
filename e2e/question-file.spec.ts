import { readFileSync } from "node:fs";
import { Document, ImageRun, Packer, Paragraph } from "docx";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, EXAM_QUESTION_PREFIX as P } from "./fixture";
import { dragOver, drop } from "./drop";
import { DOCX, word } from "./question-upload";

/** Word or PDF file → preview → everything added to the exam at once → publish checklist. */
test.use({ storageState: AUTH_FILE.teacher });

async function openUpload(page: Page, kind: RegExp): Promise<string> {
  await page.goto("/teacher/exams/new");
  await page
    .getByRole("combobox", { name: "Course", exact: true })
    .selectOption({ label: `${E2E.subjectCode} — Database Systems` });
  await page.getByLabel("Title").fill(`E2E file ${Date.now()}`);
  await page.getByRole("radio", { name: kind }).check();
  await page.getByRole("button", { name: "Next: add questions" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByRole("link", { name: "Upload Word or PDF" }).click();
  await expect(page).toHaveURL(/\/questions\/upload$/);
  return page.url().split("/").at(-3)!;
}

const fileInput = (page: Page) => page.getByLabel("Question file");
const card = (page: Page, n: number) =>
  page.getByRole("group", { name: `Question ${n}`, exact: true });

async function checkPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 360, height: 740 });
  // A message that is fading out has no fixed colours to check.
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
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

const PAPER = [
  `1. ${P} বাংলাদেশের রাজধানী কোনটি? [2]`,
  "ক. খুলনা",
  "খ. ঢাকা",
  "উত্তর: খ",
  `2. ${P} which command reads rows?`,
  "A. SELECT",
  "B. DROP",
  "Answer: C",
  `3. ${P} explain an index. [5]`,
];

test("the teacher fixes what is missing, then adds all questions at once", async ({ page }) => {
  await openUpload(page, /Written \+ MCQ/);
  await checkPhone(page, "question file upload");

  // The template can be downloaded and reads without a problem.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download Word template" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("question-paper-template.docx");
  await fileInput(page).setInputFiles({
    name: "template.docx",
    mimeType: DOCX,
    buffer: readFileSync(await download.path()),
  });
  await expect(page.getByText("5 questions ready, 14 marks.")).toBeVisible();

  // Dragged in instead of chosen: one file at a time, and never opened by the browser.
  await page.goto(page.url());
  const area = page.locator("[data-drop-area]").filter({ visible: true });
  const paper = await word(PAPER);
  await dragOver(area, [paper]);
  await expect(area).toHaveAttribute("data-dropping", "");
  await drop(area, [paper, paper]);
  await expect(page.getByText("Drop one file at a time.")).toBeVisible();
  await expect(area).not.toHaveAttribute("data-dropping", "");
  expect(await drop(page.locator("body"), [paper])).toEqual([true, true]);
  await expect(page.getByRole("heading", { name: "Check the questions" })).toHaveCount(0);
  await drop(area, [paper]);
  await expect(page.getByText("2 of 3 questions need fixing.")).toBeVisible();
  await expect(card(page, 1).getByRole("checkbox", { name: "Option B is correct" })).toBeChecked();
  await expect(card(page, 2).getByText("The answer “C” does not match an option.")).toBeVisible();
  await checkPhone(page, "question file preview");

  // Pressing the button with something missing goes there instead of saving.
  await page.getByRole("button", { name: "Show what to fix" }).click();
  await expect(card(page, 2).getByText("Tick the correct option")).toBeInViewport();
  await card(page, 2).getByRole("checkbox", { name: "Option A is correct" }).check();
  await card(page, 2).getByLabel("Marks").fill("1");
  await card(page, 3).getByLabel("Model answer").fill("It finds rows quickly.");
  await expect(page.getByText("3 questions ready, 8 marks.")).toBeVisible();
  await page.getByRole("button", { name: "Add all to exam" }).click();

  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByText("Ready to publish.")).toBeVisible();
  for (const text of ["রাজধানী", "which command reads rows", "explain an index"]) {
    await expect(page.getByRole("listitem").filter({ hasText: text })).toBeVisible();
  }

  // The same file again would double every question.
  await page.getByRole("link", { name: "Upload Word or PDF" }).click();
  await fileInput(page).setInputFiles(await word(PAPER));
  await expect(card(page, 1).getByText("This question is already in the exam")).toBeVisible();
});

test("marks are read however the paper writes them", async ({ page }) => {
  await openUpload(page, /Written \+ MCQ/);
  await fileInput(page).setInputFiles(
    await word([
      `1. ${P} what is a process? 5 marks`,
      "Model answer: A running program.",
      `2. ${P} what is a thread? Marks: 4`,
      "Model answer: A part of a process.",
      `3. ${P} what is a deadlock, with an example? [2+3]`,
      "Model answer: Both wait for each other.",
      `4. ${P} grade a student who got 5 marks`,
      "Model answer: F",
    ]),
  );
  for (const [n, marks] of [
    [1, "5"],
    [2, "4"],
    [3, "5"],
    [4, ""],
  ] as const) {
    await expect(card(page, n).getByLabel("Marks")).toHaveValue(marks);
  }
  await expect(card(page, 4).getByText("Marks must be greater than 0")).toBeVisible();
  await card(page, 4).getByLabel("Marks").fill("1");
  await expect(page.getByText("4 questions ready, 15 marks.")).toBeVisible();
  await checkPhone(page, "marks in words");
  await page.getByRole("button", { name: "Add all to exam" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  const added = page.getByRole("listitem").filter({ hasText: "what is a process?" });
  await expect(added).toBeVisible();
  await expect(added).not.toContainText("5 marks");
});

test("a file that cannot be read says why, and written questions stay out of an MCQ exam", async ({
  page,
}) => {
  const examId = await openUpload(page, /MCQ only/);
  const alert = page.getByRole("alert").filter({ hasText: /./ });
  await fileInput(page).setInputFiles({
    name: "old.doc",
    mimeType: "application/msword",
    buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]),
  });
  await expect(alert.filter({ hasText: "save it as .docx" })).toBeVisible();

  // A PDF made by the browser, and one page of it with nothing to read (like a scan).
  const maker = await page.context().newPage();
  const pdf = async (html: string) => {
    await maker.setContent(html);
    return { name: "paper.pdf", mimeType: "application/pdf", buffer: await maker.pdf() };
  };
  await fileInput(page).setInputFiles(await pdf("<div style='height:9px;background:#000'></div>"));
  await expect(alert.filter({ hasText: "This PDF is a scan" })).toBeVisible();
  await fileInput(page).setInputFiles(
    await pdf(
      `<p>1. ${P} which is a key? [1]</p><p>A. id</p><p>B. name</p><p>Answer: A</p><p>2. ${P} why? [5]</p><p>Model answer: So</p>`,
    ),
  );
  await expect(page.getByText("1 written question was left out")).toBeVisible();
  await expect(page.getByText("1 question ready, 1 mark.")).toBeVisible();

  // A student, or a request from another site, gets nothing.
  const url = new URL(`/api/exams/${examId}/question-file`, page.url());
  const multipart = { file: await word(PAPER) };
  const student = await page.context().browser()!.newContext({ storageState: AUTH_FILE.student });
  const refused = await student.request.post(url.href, {
    headers: { origin: url.origin },
    multipart,
  });
  expect(refused.status()).toBe(403);
  await student.close();
  const foreign = await page.request.post(url.href, {
    headers: { origin: "https://example.com" },
    multipart,
  });
  expect(foreign.status()).toBe(403);
});

const CHART = `<svg width="420" height="90" style="display:block"><rect x="10" y="10" width="200" height="40" fill="#ded8ff" stroke="#000"/><rect x="210" y="10" width="200" height="40" fill="#d5eee4" stroke="#000"/><text x="100" y="35">P1</text><text x="300" y="35">P2</text><text x="8" y="70">0</text><text x="206" y="70">2</text><text x="402" y="70">4</text></svg>`;

test("graphs of a PDF and pictures of a Word file come along to their questions", async ({
  page,
}) => {
  await openUpload(page, /Written \+ MCQ/);
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Over plain http the site's own security header sends some menu links to https.
    if (m.text().includes("ERR_SSL") && !/pdf|question-images/.test(m.location().url)) return;
    problems.push(`${m.text()} ${m.location().url}`);
  });
  const maker = await page.context().newPage();
  await maker.setContent(
    `<p>1. ${P} plain? [1]</p><p>Model answer: So</p><p>2. ${P} CPU Scheduling (2 Marks)</p><p>Study the Gantt chart:</p>${CHART}<p>a) What is it?</p><p>b) Identify the order.</p><p>Model answer: P1, P2</p>`,
  );
  const pdf = await maker.pdf();
  await fileInput(page).setInputFiles({
    name: "paper.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await expect(page.getByText("2 questions ready, 3 marks.")).toBeVisible({ timeout: 20_000 });
  const picture = (n: number) => card(page, n).getByAltText("Picture attached to this question");
  await expect(picture(1)).toHaveCount(0);
  await expect(picture(2)).toBeVisible();
  // The cut-out holds the two coloured boxes, not a blank piece of paper.
  const colours = await picture(2).evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0);
    const at = (x: number) =>
      [...context.getImageData(canvas.width * x, canvas.height * 0.2, 1, 1).data].slice(0, 3);
    return [at(0.2), at(0.8)];
  });
  expect(colours[0]![2]).toBeGreaterThan(colours[0]![1]! + 20);
  expect(colours[1]![1]).toBeGreaterThan(colours[1]![0]! + 10);
  await expect(card(page, 2).getByLabel("Question text")).toHaveValue(/a\) What is it\?/);
  await expect(card(page, 2).getByLabel("Describe the picture")).toHaveValue(
    /^Picture for question 2: /,
  );
  await checkPhone(page, "question file pictures");

  const png = await maker.locator("svg").screenshot();
  await maker.close();
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph(`1. ${P} what does the graph show? [5]`),
          new Paragraph({
            children: [
              new ImageRun({ type: "png", data: png, transformation: { width: 300, height: 64 } }),
            ],
          }),
          new Paragraph("Model answer: A schedule"),
        ],
      },
    ],
  });
  await fileInput(page).setInputFiles({
    name: "paper.docx",
    mimeType: DOCX,
    buffer: await Packer.toBuffer(doc),
  });
  await expect(page.getByText("1 question ready, 5 marks.")).toBeVisible({ timeout: 20_000 });
  await expect(picture(1)).toBeVisible();
  await page.getByRole("button", { name: "Add all to exam" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByText("Ready to publish.")).toBeVisible();
  await page.getByRole("link", { name: /^Edit/ }).last().click();
  await expect(page).toHaveURL(/\/questions\/[^/]+\/edit$/);
  await expect(
    page.getByAltText("Picture attached to this question").filter({ visible: true }),
  ).toBeVisible();
  expect(problems).toEqual([]);

  // A real paper given on the command line, for looking at the result.
  if (process.env.E2E_PAPER) {
    await openUpload(page, /Written \+ MCQ/);
    await fileInput(page).setInputFiles(process.env.E2E_PAPER);
    await expect(page.getByText(/questions? needs? fixing|ready,/)).toBeVisible({
      timeout: 30_000,
    });
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/real-paper.png`, fullPage: true });
  }
});
