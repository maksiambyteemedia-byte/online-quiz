import { devices, expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { expectNoSeriousA11yViolations } from "./axe";
import { AUTH_FILE, readFixture } from "./fixture";

/**
 * Photos of written answers on a phone, in an exam that closes when the student leaves twice: the
 * camera and gallery never count, a page dropped by the phone comes back intact, and the screen
 * stays on. Real phones are checked by hand (`docs/phone-checklist.md`).
 */
test.describe.configure({ mode: "serial" });

const { userAgent, viewport, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];

const show = (page: Page, state: "hidden" | "visible") =>
  page.evaluate((s) => {
    Object.defineProperty(document, "visibilityState", { value: s, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

/** Lets the page believe that this many minutes went by. */
const minutesPass = (page: Page, minutes: number) =>
  page.evaluate((m) => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + m * 60_000;
  }, minutes);

const leaveReply = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith("/events") && r.request().method() === "POST");

/** Taps the photo button; the page is hidden while the camera is open. */
async function openCamera(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add photo of your paper" }).click();
  const opened = await chooser;
  await show(page, "hidden");
  return opened;
}

const lockCount = (page: Page) =>
  page.evaluate(() => (window as unknown as { screenLocks: number }).screenLocks);

let attemptId = "";

test.describe("student", () => {
  test.use({
    storageState: AUTH_FILE.student,
    userAgent,
    viewport,
    deviceScaleFactor,
    isMobile,
    hasTouch,
  });

  test("camera and gallery never count as leaving", async ({ page }) => {
    // A stand-in for the browser's screen lock: like the real one, it ends when the page is hidden.
    await page.addInitScript(() => {
      const counter = window as unknown as { screenLocks: number };
      counter.screenLocks = 0;
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: {
          request: async () => {
            counter.screenLocks += 1;
            const lock = { released: false, release: async () => void (lock.released = true) };
            document.addEventListener("visibilitychange", () => {
              if (document.visibilityState === "hidden") lock.released = true;
            });
            return lock;
          },
        },
      });
    });
    const reports: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/events")) reports.push(r.postData() ?? "");
    });

    await page.goto(`/student/exams/${readFixture().cameraExamId}`);
    await page.getByRole("button", { name: /^Start (exam|attempt)/ }).click();
    await page.getByRole("button", { name: "Start now" }).click();
    await expect(page.getByRole("heading", { name: "Question 1 of 2" })).toBeVisible();
    attemptId = page.url().split("/").at(-1)!;
    await expect.poll(() => lockCount(page)).toBe(1);
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: "Question 2 of 2" })).toBeVisible();

    // A photo: nothing is reported, and the screen lock is back afterwards.
    const buffer = await sharp({
      create: { width: 900, height: 1200, channels: 3, background: "#f5f2ea" },
    })
      .jpeg()
      .toBuffer();
    const camera = await openCamera(page);
    await page.waitForTimeout(500);
    await camera.setFiles({ name: "page.jpg", mimeType: "image/jpeg", buffer });
    // The browser may hand over the photo well before it shows the page again.
    await page.waitForTimeout(2_000);
    await show(page, "visible");
    const photo = page.getByAltText("Page 1 of your written answer");
    await expect(photo).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => lockCount(page)).toBe(2);
    expect(reports).toEqual([]);

    // Looking at it stays in the exam: no other tab.
    await photo.click();
    await expect(page.getByAltText("Page 1, enlarged")).toBeVisible();
    await expectNoSeriousA11yViolations(page, "enlarged answer photo");
    await page.keyboard.press("Escape");
    await expect(page.getByAltText("Page 1, enlarged")).toBeHidden();
    expect(page.context().pages()).toHaveLength(1);

    // Three times very long: recorded, but no warning and never closed.
    for (let i = 0; i < 3; i++) {
      await openCamera(page);
      await minutesPass(page, 3);
      const reply = leaveReply(page);
      await show(page, "visible");
      expect(await (await reply).json()).toEqual({ leaveCount: 0, closed: false });
      await expect(page.getByText(/does not count as leaving/).first()).toBeVisible();
    }
    await expect(page.getByText("This is your only warning.")).toHaveCount(0);

    // The phone drops the page while the camera is open: same question, photo there, no leave.
    await openCamera(page);
    reports.length = 0;
    await page.reload();
    await expect(page.getByText(/The page was loaded again/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Question 2 of 2" })).toBeVisible();
    await expect(page.getByAltText("Page 1 of your written answer")).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(reports).toEqual([]);

    // The camera is no excuse later on: once the page is touched, leaving counts again.
    await openCamera(page);
    await show(page, "visible");
    await page.getByRole("heading", { name: "Question 2 of 2" }).click();
    await page.waitForTimeout(1_800);
    const reply = leaveReply(page);
    await show(page, "hidden");
    expect(await (await reply).json()).toEqual({ leaveCount: 1, closed: false });
    await show(page, "visible");
    await expect(page.getByText("This is your only warning.")).toBeVisible();
    await page.getByRole("button", { name: "Back to the exam" }).click();
  });

  test("is told when the device cannot keep its screen on", async ({ page }) => {
    await page.addInitScript(() => {
      delete (Navigator.prototype as unknown as { wakeLock?: unknown }).wakeLock;
    });
    await page.goto(`/attempt/${attemptId}`);
    await expect(page.getByText(/may turn its screen off by itself/)).toBeVisible();
    await page.getByRole("banner").getByRole("button", { name: "Submit" }).click();
    await page.getByRole("button", { name: "Submit now" }).click();
    await expect(page).toHaveURL(/submitted=/);
  });
});

test.describe("teacher", () => {
  test.use({ storageState: AUTH_FILE.teacher });

  test("sees long camera use, marked as not counted", async ({ page }) => {
    await page.goto(`/teacher/exams/${readFixture().cameraExamId}/results/${attemptId}`);
    await expect(page.getByText("Submitted by the student")).toBeVisible();
    await expect(page.getByText("Camera or gallery open for long (not counted)")).toHaveCount(3);
  });
});
