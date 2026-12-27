import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, EXAM_QUESTION_PREFIX } from "./fixture";

test.use({ storageState: AUTH_FILE.teacher });

async function newExam(page: Page, title: string, kind: RegExp | null) {
  await page.goto("/teacher/exams/new");
  await page
    .getByRole("combobox", { name: "Course", exact: true })
    .selectOption({ label: `${E2E.subjectCode} — Database Systems` });
  await page.getByLabel("Title").fill(title);
  if (kind) await page.getByRole("radio", { name: kind }).check();
  await page.getByRole("button", { name: "Next: write questions" }).click();
}

const marks = (page: Page) => page.getByRole("textbox", { name: "Marks", exact: true });
const addToExam = (page: Page) => page.getByRole("button", { name: "Add to exam" }).click();

test("an MCQ exam needs a type, an answer key and marks", async ({ page }) => {
  const title = `E2E MCQ only ${Date.now()}`;
  await newExam(page, title, null);
  await expect(page.getByText("Choose the exam type")).toBeVisible();
  await page.getByRole("radio", { name: /MCQ only/ }).check();
  await page.getByRole("button", { name: "Next: write questions" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();

  // Only MCQ is offered, and no option starts as the correct one.
  await page.getByRole("link", { name: "Add question" }).click();
  await expect(page.getByRole("radio", { name: /Single choice/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Written answer/ })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: /Short answer/ })).toHaveCount(0);
  await page
    .getByLabel("Question text")
    .fill(`${EXAM_QUESTION_PREFIX} which key identifies a row?`);
  // Three options are enough: the empty last box is left out.
  for (const [letter, text] of ["Primary", "Foreign", "Index"].entries())
    await page.getByLabel(`Option ${"ABCD"[letter]} text`).fill(text);
  // Only the key is missing: the message far below the button is brought into view.
  await marks(page).fill("2");
  await page.evaluate(() => window.scrollTo(0, 0));
  await addToExam(page);
  await expect(page.getByText("Mark exactly one option as correct")).toBeInViewport();
  await expect(page.getByText("Not saved yet. Fix what is marked in red.")).toBeVisible();
  await expect(page.getByText("Option text is required")).toHaveCount(0);
  await marks(page).fill("");
  await expect(page.getByText("Marks must be greater than 0")).toBeVisible();
  await expectNoSeriousA11yViolations(page, "question form with missing key and marks");

  await page.getByRole("radio", { name: "Option A is the correct answer" }).check();
  await marks(page).fill("2");
  await addToExam(page);
  await expect(page).toHaveURL(/\/edit$/, { timeout: 15_000 });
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
  await page.getByRole("link", { name: "Add question" }).click();
  await page.getByRole("radio", { name: /Written answer/ }).check();
  await page.getByLabel("Question text").fill(`${EXAM_QUESTION_PREFIX} explain a foreign key.`);
  await marks(page).fill("5");
  await addToExam(page);
  await expect(page.getByText("Write the model answer")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByLabel("Model answer").fill("A column that points to another table's key.");
  await addToExam(page);
  await expect(page).toHaveURL(/\/edit$/, { timeout: 15_000 });
  await expect(page.getByText("Ready to publish.")).toBeVisible();
});
