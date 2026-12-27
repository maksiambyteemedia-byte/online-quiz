import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { expectNoSeriousA11yViolations } from "./axe";
import { drop, paste } from "./drop";
import { AUTH_FILE, PICTURE_QUESTION_PREFIX, readFixture } from "./fixture";
import { addAll, openPreview } from "./question-upload";

/**
 * Question pictures: a teacher uploads one in the editor (it must be described), sees it in the
 * preview, and nobody else can load it — students only get pictures of exams they have started
 * (checked in exam-flow.spec.ts), and signed-out visitors get nothing.
 */
test.describe.configure({ mode: "serial" });

const picture = () =>
  sharp({ create: { width: 900, height: 500, channels: 3, background: "#10b981" } })
    .png()
    .toBuffer();

let pictureSrc = "";

test.describe("teacher", () => {
  test.use({ storageState: AUTH_FILE.teacher });

  test("uploads a picture, has to describe it, and sees it in the preview", async ({ page }) => {
    await page.goto(`/teacher/exams/${readFixture().draftExamId}/edit`);
    const stem = `${PICTURE_QUESTION_PREFIX} ${Date.now()}: what does it show?`;
    await openPreview(page, [`1. ${stem} [5]`, "Model answer: A rectangle."]);

    // Dropped on the question, or pasted while writing in it.
    const card = page.getByRole("group", { name: "Question 1", exact: true });
    const preview = card.getByAltText("Picture attached to this question");
    const file = { name: "chart.png", mimeType: "image/png", buffer: await picture() };
    await drop(card, [{ ...file, name: "a.pdf", mimeType: "application/pdf" }]);
    await expect(card.getByText(/Only pictures can be added here/)).toBeVisible();
    await drop(card, [file]);
    await expect(preview).toBeVisible({ timeout: 15_000 });
    await card.getByRole("button", { name: "Remove picture" }).click();
    await expect(preview).toHaveCount(0);
    await paste(card.getByLabel("Question text"), [file]);
    await expect(preview).toBeVisible({ timeout: 15_000 });
    await card.getByRole("button", { name: "Remove picture" }).click();

    await page.getByLabel("Choose a picture for the question").setInputFiles({
      name: "chart.png",
      mimeType: "image/png",
      buffer: await picture(),
    });
    await expect(page.getByAltText("Picture attached to this question")).toBeVisible({
      timeout: 15_000,
    });

    // A picture without a description is refused.
    await page.getByRole("button", { name: "Show what to fix" }).click();
    await expect(page.getByText(/Describe the picture \(at least 3 characters\)/)).toBeVisible();
    await page.getByLabel("Describe the picture", { exact: true }).fill("A green rectangle");
    await expectNoSeriousA11yViolations(page, "question editor with a picture");

    await addAll(page);
    const row = page.getByRole("listitem").filter({ hasText: stem });
    const edit = await row.getByRole("link", { name: /^Edit/ }).getAttribute("href");
    await page.goto(`/teacher/questions/${edit!.split("/").at(-2)}`);
    const shown = page.locator('img[alt="A green rectangle"]');
    await expect(shown).toBeVisible();
    pictureSrc = (await shown.getAttribute("src")) ?? "";
    expect(pictureSrc).toMatch(/^\/api\/question-images\/[^/]+$/);

    const response = await page.request.get(pictureSrc);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/webp");
  });
});

test.describe("student", () => {
  test.use({ storageState: AUTH_FILE.student });

  test("cannot load a picture from a question bank", async ({ request }) => {
    expect(pictureSrc).not.toBe("");
    expect((await request.get(pictureSrc)).status()).toBe(404);
  });

  test("cannot upload pictures", async ({ request, baseURL }) => {
    const response = await request.post("/api/question-images", {
      headers: { Origin: baseURL!, "Sec-Fetch-Site": "same-origin" },
      multipart: { file: { name: "x.png", mimeType: "image/png", buffer: await picture() } },
    });
    expect(response.status()).toBe(403);
  });
});

test("signed-out visitors cannot load pictures", async ({ playwright, baseURL }) => {
  const anonymous = await playwright.request.newContext({ baseURL });
  expect((await anonymous.get(pictureSrc)).status()).toBe(401);
  await anonymous.dispose();
});
