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

test("both class tests give an average for teacher and student, a final is not counted", async ({
  browser,
}) => {
  test.slow();
  const { marks } = readFixture();
  const teacher = await (await browser.newContext({ storageState: AUTH_FILE.teacher })).newPage();
  const student = await (await browser.newContext()).newPage();
  const admin = await (await browser.newContext({ storageState: AUTH_FILE.admin })).newPage();
  const marksUrl = `/teacher/groups/${marks.groupId}/marks/${marks.subjectId}`;
  const row = (name: string) => teacher.getByRole("row").filter({ hasText: name });

  // From the batch page: both class tests count, any other exam does not.
  await teacher.goto(`/teacher/groups/${marks.groupId}`);
  await phoneCheck(teacher, "marks-batch");
  await teacher.getByRole("link", { name: "Marks in E2E Marks Course" }).click();
  await expect(row("E2E Marks Student")).toContainText("15/30 (50%)");
  await expect(row("E2E Marks Student")).toContainText("2/10 (20%)");
  await expect(row("E2E Absent Student")).toContainText("0/30 (0%)");
  await expect(row("E2E Absent Student")).toContainText("0 (not taken)");

  await expect(teacher.getByText("Final Exam")).toHaveCount(0);

  // Without a second class test there is no average. What an exam counts as can change later.
  const countAs = async (label: string) => {
    await teacher.goto(`/teacher/exams/${marks.testTwoId}/edit`);
    const field = teacher.getByLabel("Counts as");
    await expect(field.getByRole("option")).toHaveCount(3);
    await field.selectOption({ label });
    await teacher.getByRole("button", { name: "Save settings" }).click();
    await expect(teacher.getByText("Settings saved.")).toBeVisible();
  };
  await countAs("Other (not a class test)");
  await teacher.goto(marksUrl);
  await expect(row("E2E Marks Student")).toContainText("2/10 (20%)");
  await expect(row("E2E Marks Student")).not.toContainText("/30");

  await signIn(student, E2E.marksStudentNo, BATCH);
  await expect(student).toHaveURL(/\/student$/);
  const card = student.getByRole("listitem").filter({ hasText: "E2E Marks Course" }).last();
  await expect(card).toContainText("After both tests");
  await expect(card).not.toContainText("Final Exam");
  await phoneCheck(student, "marks-student-one-test");

  // As soon as both count, the average is there by itself.
  await countAs("Class Test 2");
  await student.reload();
  await expect(card).toContainText("Class test average15/30 (50%)");
  await teacher.goto(marksUrl);
  await expect(row("E2E Marks Student")).toContainText("15/30 (50%)");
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
  expect(line.slice(4)).toEqual([20, 80, 50, 15]);

  // The administrator changes what it is out of; the average follows.
  await admin.goto(`/admin/subjects/${marks.subjectId}`);
  const share = admin.getByLabel("Class test marks");
  await expect(share).toHaveValue("30");
  await share.fill("");
  await admin.getByRole("button", { name: "Save course" }).click();
  await expect(admin.getByText("Enter a number from 0 to 100")).toBeVisible();
  await share.fill("40");
  await admin.getByRole("button", { name: "Save course" }).click();
  await expect(admin.getByText("Enter a number from 0 to 100")).toHaveCount(0);
  await expect(async () => {
    await student.goto("/student");
    await expect(card).toContainText("20/40 (50%)", { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expectNoSeriousA11yViolations(student, "class test average");
  await phoneCheck(student, "marks-student");

  // Students get neither the table nor the file.
  const file = await student.request.get(
    `/api/groups/${marks.groupId}/marks/${marks.subjectId}/export`,
  );
  expect(file.status()).toBe(403);
});
