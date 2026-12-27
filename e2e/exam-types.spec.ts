import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, EXAM_QUESTION_PREFIX } from "./fixture";
import { addAll, openPreview } from "./question-upload";

test.use({ storageState: AUTH_FILE.teacher });

async function newExam(page: Page, title: string, kind: RegExp | null) {
  await page.goto("/teacher/exams/new");
  await page
    .getByRole("combobox", { name: "Course", exact: true })
    .selectOption({ label: `${E2E.subjectCode} — Database Systems` });
  await page.getByLabel("Title").fill(title);
  if (kind) await page.getByRole("radio", { name: kind }).check();
  await page.getByRole("button", { name: "Next: add questions" }).click();
}

const marks = (page: Page) => page.getByRole("textbox", { name: "Marks", exact: true });

test("an MCQ exam needs a type, an answer key and marks", async ({ page }) => {
  const title = `E2E MCQ only ${Date.now()}`;
  await newExam(page, title, null);
  await expect(page.getByText("Choose the exam type")).toBeVisible();
  await page.getByRole("radio", { name: /MCQ only/ }).check();
  await page.getByRole("button", { name: "Next: add questions" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();

  // Questions come from a file only: there is no form to type a new one.
  await expect(page.getByRole("link", { name: "Add question" })).toHaveCount(0);
  const typing = await page.request.get(page.url().replace(/edit$/, "questions/new"));
  expect(typing.status()).toBe(404);

  // A missing key or missing marks stops the questions from being added.
  await openPreview(page, [
    `1. ${EXAM_QUESTION_PREFIX} which key identifies a row?`,
    "A. Primary",
    "B. Foreign",
  ]);
  await expect(page.getByText("Tick the correct option")).toBeVisible();
  await expect(page.getByText("Marks must be greater than 0")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add all to exam" })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Option A is correct" }).check();
  await marks(page).fill("2");
  await addAll(page);
  await expect(page.getByText("Ready to publish.")).toBeVisible();

  // A saved question can still be corrected; the message is brought into view.
  await page.getByRole("link", { name: "Edit question 1" }).click();
  await expect(page.getByLabel("Option B text")).toHaveValue("Foreign");
  await page.getByLabel("Option B text").fill("");
  await page.getByLabel("Option B text").blur();
  await marks(page).fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Option text is required")).toBeInViewport();
  await expect(page.getByText("Not saved yet. Fix what is marked in red.")).toBeVisible();
  await expect(page.getByText("Marks must be greater than 0")).toBeVisible();
  await expectNoSeriousA11yViolations(page, "question form with missing option and marks");
  await page.getByLabel("Option B text").fill("Candidate");
  await marks(page).fill("3");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/edit$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Questions", exact: true })).toBeVisible();
  await expect(page.getByText("Ready to publish.")).toBeVisible();
  // Results publish on their own unless the teacher chooses otherwise.
  await page.locator("summary").filter({ visible: true, hasText: "More settings" }).click();
  await expect(
    page.getByRole("radio", { name: /Automatically, as soon as every answer is marked/ }),
  ).toBeChecked();

  // Changing the type brings the missing written question up again.
  await page.getByRole("radio", { name: /Written \+ MCQ/ }).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText(/Add at least one written question/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
  await page.getByRole("radio", { name: /MCQ only/ }).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Publish" }).click();
  await page.getByRole("button", { name: "Publish exam" }).click();
  await expect(page.getByText(/^Published\. Each attempt/)).toBeVisible();
  // Published: the type is shown, not editable; other settings still save.
  await expect(page.getByText("Exam type: MCQ only")).toBeVisible();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.").last()).toBeVisible();
});

test("a written question needs a model answer", async ({ page }) => {
  await newExam(page, `E2E written type ${Date.now()}`, /Written \+ MCQ/);
  await expect(page).toHaveURL(/\/edit$/);
  await openPreview(page, [`1. ${EXAM_QUESTION_PREFIX} explain a foreign key. [5]`]);
  await expect(page.getByText("Write the model answer")).toBeVisible();
  await page.getByLabel("Model answer").fill("A column that points to another table's key.");
  await addAll(page);
  await expect(page.getByText("Ready to publish.")).toBeVisible();
});
