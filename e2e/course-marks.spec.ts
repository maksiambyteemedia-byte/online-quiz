import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, E2E, readFixture } from "./fixture";
import { signIn } from "./sign-in";

const BATCH = "E2E marks batch";

async function phoneCheck(page: Page, name: string) {
  await page.setViewportSize({ width: 360, height: 740 });
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide, `${name} is wider than a phone`).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS)
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  if (process.env.E2E_SHOTS)
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true });
}

test("class tests and the final add up to a course total for teacher and student", async ({
  browser,
}) => {
  test.slow();
  const { marks } = readFixture();
  const teacher = await (await browser.newContext({ storageState: AUTH_FILE.teacher })).newPage();
  const student = await (await browser.newContext()).newPage();
  const admin = await (await browser.newContext({ storageState: AUTH_FILE.admin })).newPage();
  const marksUrl = `/teacher/groups/${marks.groupId}/marks/${marks.subjectId}`;
  const row = (name: string) => teacher.getByRole("row").filter({ hasText: name });

  // From the batch page: two class tests count, the later final is still an "other" exam.
  await teacher.goto(`/teacher/groups/${marks.groupId}`);
  await phoneCheck(teacher, "marks-batch");
  await teacher.getByRole("link", { name: "Marks in E2E Marks Course" }).click();
  await expect(row("E2E Marks Student")).toContainText("15/30 so far");
  await expect(row("E2E Marks Student")).toContainText("2/10 (20%)");
  await expect(row("E2E Absent Student")).toContainText("0/30 so far");
  await expect(row("E2E Absent Student")).toContainText("0 (not taken)");

  // What an exam counts as can change after students took it. Unreleased, it does not count yet.
  await teacher.goto(`/teacher/exams/${marks.finalExamId}/edit`);
  await teacher.getByLabel("Counts as").selectOption({ label: "Final Exam" });
  await teacher.getByRole("button", { name: "Save settings" }).click();
  await expect(teacher.getByText("Settings saved.")).toBeVisible();
  await teacher.goto(marksUrl);
  await expect(row("E2E Marks Student")).toContainText("No result yet");
  await expect(row("E2E Marks Student")).toContainText("15/30 so far");

  await signIn(student, E2E.marksStudentNo, BATCH);
  await expect(student).toHaveURL(/\/student$/);
  const card = student.getByRole("listitem").filter({ hasText: "E2E Marks Course" }).last();
  await expect(card).toContainText("15/30 so far");
  await expect(card).not.toContainText("6/10");

  await teacher.goto(`/teacher/exams/${marks.finalExamId}/results`);
  await teacher.getByRole("button", { name: /Release results/ }).click();
  await teacher.getByRole("alertdialog").getByRole("button", { name: "Release results" }).click();
  await expect(teacher.getByRole("button", { name: /Release results/ })).toHaveCount(0);
  await teacher.goto(marksUrl);
  await expect(row("E2E Marks Student")).toContainText("57/100");
  await expect(row("E2E Absent Student")).toContainText("0/100");
  await expectNoSeriousA11yViolations(teacher, "course marks");
  await phoneCheck(teacher, "marks-table");

  const [download] = await Promise.all([
    teacher.waitForEvent("download"),
    teacher.getByRole("link", { name: "Excel" }).click(),
  ]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await download.path());
  const line = book.worksheets[0]!.getSheetValues().find(
    (r) => Array.isArray(r) && r[1] === "E2E Marks Student",
  ) as unknown[];
  expect(line[2]).toBe(E2E.marksStudentNo);
  expect(line.slice(4, 12)).toEqual([20, 80, 60, 15, 42, 57, 100, "yes"]);

  // The administrator changes the share; the totals follow.
  await admin.goto(`/admin/subjects/${marks.subjectId}`);
  const share = admin.getByLabel("Class tests (%)");
  await expect(share).toHaveValue("30");
  await share.fill("");
  await admin.getByRole("button", { name: "Save course" }).click();
  await expect(admin.getByText("Enter a number from 0 to 100")).toBeVisible();
  await share.fill("40");
  await admin.getByRole("button", { name: "Save course" }).click();
  await expect(admin.getByText("Enter a number from 0 to 100")).toHaveCount(0);
  await expect(async () => {
    await student.goto("/student");
    await expect(card).toContainText("56/100", { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(card).toContainText("6/10 (60%)");
  await expectNoSeriousA11yViolations(student, "course total");
  await phoneCheck(student, "marks-student");

  // Students get neither the table nor the file.
  const file = await student.request.get(
    `/api/groups/${marks.groupId}/marks/${marks.subjectId}/export`,
  );
  expect(file.status()).toBe(403);
});
