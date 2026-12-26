import { expect, test, type Page } from "@playwright/test";
import { AUTH_FILE, readFixture } from "./fixture";

/**
 * Every page a role can reach by its links, on a small phone: nothing may be wider than the
 * screen. Pages that differ only by an id are visited once.
 */
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const shape = (path: string) =>
  path
    .split("/")
    .map((part) => (/^(c[a-z0-9]{20,}|seed-.+)$/.test(part) ? "[id]" : part))
    .join("/");

async function crawl(page: Page, role: string, start: string[]) {
  const queue = [...start];
  const seen = new Set<string>();
  const problems: string[] = [];
  while (queue.length > 0) {
    const path = queue.shift()!;
    if (seen.has(shape(path))) continue;
    seen.add(shape(path));
    const response = await page.goto(path);
    if ((response?.status() ?? 500) >= 400) problems.push(`${path}: status ${response?.status()}`);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("main").first()).toBeVisible();
    const found = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      return {
        extra: document.documentElement.scrollWidth - width,
        links: [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
          .filter((a) => a.origin === location.origin)
          .map((a) => a.pathname),
      };
    });
    if (found.extra > 0) problems.push(`${path}: ${found.extra}px too wide`);
    if (process.env.E2E_SHOTS) {
      const name = shape(new URL(page.url()).pathname).replaceAll("/", "_");
      await page.screenshot({
        path: `${process.env.E2E_SHOTS}/phone${name}.png`,
        fullPage: true,
      });
    }
    queue.push(
      ...found.links.filter(
        (p) => p.startsWith(`/${role}`) || /^\/(notifications|profile)$/.test(p),
      ),
    );
  }
  expect(problems).toEqual([]);
  return seen;
}

test("public pages fit a phone", async ({ page }) => {
  const seen = await crawl(page, "none", ["/", "/login", "/register", "/forgot-password"]);
  expect(seen.size).toBe(4);
});

test.describe("student", () => {
  test.use({ storageState: AUTH_FILE.student });
  test("student pages fit a phone", async ({ page }) => {
    const { closedExamId } = readFixture();
    await crawl(page, "student", ["/student", `/student/exams/${closedExamId}`]);
  });
});

test.describe("teacher", () => {
  test.use({ storageState: AUTH_FILE.teacher });
  test("teacher pages fit a phone", async ({ page }) => {
    test.setTimeout(240_000);
    const { closedExamId, draftExamId } = readFixture();
    await crawl(page, "teacher", [
      "/teacher",
      `/teacher/exams/${closedExamId}/results`,
      `/teacher/exams/${closedExamId}/analytics`,
      `/teacher/exams/${draftExamId}/edit`,
      "/teacher/classes",
      "/teacher/banks",
      "/teacher/questions",
    ]);
  });
});

test.describe("admin", () => {
  test.use({ storageState: AUTH_FILE.admin });
  test("admin pages fit a phone", async ({ page }) => {
    test.setTimeout(240_000);
    await crawl(page, "admin", ["/admin", "/admin/reports", "/admin/audit-log"]);
  });
});
