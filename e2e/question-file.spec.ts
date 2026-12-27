import { readFileSync } from "node:fs";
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
