import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { E2E, readFixture } from "./fixture";
import { signIn } from "./sign-in";

test("a teacher opens a batch, creates an exam there, and publishing invites the batch", async ({
  page,
  browser,
}) => {
  const { flow } = readFixture();
  const title = `E2E batch exam ${Date.now()}`;

  // No administrator gave this teacher a course, and someone else made the batch.
  await signIn(page, E2E.newTeacherEmail);
  await expect(page).toHaveURL(/\/teacher$/);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Batches" })
    .click();
  // The overview shows the same link: wait until its page is gone.
  await expect(page).toHaveURL(/\/teacher\/groups$/);
  await page.getByRole("link", { name: "Open batch : E2E flow batch" }).click();
  await expect(page).toHaveURL(new RegExp(`/teacher/groups/${flow.groupId}$`));
  await expect(page.getByText("E2E Batch Student")).toBeVisible();
  await expect(page.getByText(E2E.batchStudentEmail)).toBeVisible();
  await expect(page.getByRole("link", { name: "Manage batch" })).toHaveCount(0);
  await expectNoSeriousA11yViolations(page, "teacher batch");

  await page.getByRole("link", { name: /Create exam/ }).click();
  await expect(page.getByRole("combobox", { name: "Batch", exact: true })).toHaveValue(
    flow.groupId,
  );
  const course = page.getByRole("combobox", { name: "Course", exact: true });
  await expect(course.locator("option")).toHaveCount(1);
  await expect(course).toContainText(E2E.subjectCode);
  await expectNoSeriousA11yViolations(page, "new exam in a batch");

  // Without a batch other batches' courses are offered; coming back keeps to this batch.
  await page.getByRole("combobox", { name: "Batch", exact: true }).selectOption("");
  await course.selectOption(flow.otherSubjectId);
  await page.getByRole("combobox", { name: "Batch", exact: true }).selectOption(flow.groupId);
  await expect(course.locator("option")).toHaveCount(1);
  await expect(course.locator("option:checked")).toContainText(E2E.subjectCode);

  await page.getByLabel("Title").fill(title);
  await page.getByRole("radio", { name: /Written \+ MCQ/ }).check();
  await page.getByRole("button", { name: "Next: write questions" }).click();
  await expect(page).toHaveURL(/\/teacher\/exams\/[^/]+\/edit$/);

  await page.getByRole("link", { name: "Add question" }).click();
  await page.getByRole("radio", { name: /Written answer/ }).check();
  await page.getByLabel("Question text").fill("Explain normalisation.");
  await page.getByLabel("Model answer").fill("Splitting tables to avoid repeated data.");
  await page.getByRole("textbox", { name: "Marks", exact: true }).fill("5");
  await page.getByRole("button", { name: "Add to exam" }).click();
  await expect(page).toHaveURL(/\/edit$/, { timeout: 15_000 });

  // The batch hears nothing before the exam is published.
  const context = await browser.newContext();
  const student = await context.newPage();
  await signIn(student, E2E.batchStudentEmail, "E2E flow batch");
  await expect(student).toHaveURL(/\/student$/);
  await student.goto("/notifications");
  await expect(student.getByText(title)).toHaveCount(0);

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "E2E flow batch (1 student) will be invited and notified.",
  );
  await page.getByRole("button", { name: "Publish exam" }).click();
  await expect(page.getByText(/^Published\. Each attempt/)).toBeVisible();

  await expect(async () => {
    await student.goto("/notifications");
    await expect(student.getByText(title).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await student.goto("/student");
  await expect(student.getByText(title).first()).toBeVisible();
  await context.close();

  // The batch page now leads to the results.
  await page.goto(`/teacher/groups/${flow.groupId}`);
  await page.getByRole("link", { name: `Results of ${title}` }).click();
  await expect(page).toHaveURL(/\/teacher\/exams\/[^/]+\/results$/);

  // Someone else's batch can be opened, not changed.
  await page.goto(`/teacher/groups/${flow.groupId}/manage`);
  await expect(page.getByRole("button", { name: "Save batch" })).toHaveCount(0);
  await expect(page.getByLabel("Add students by email")).toHaveCount(0);
});
