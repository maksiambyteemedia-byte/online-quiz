import { expect, test } from "@playwright/test";
import { AUTH_FILE } from "./fixture";

test.use({ storageState: AUTH_FILE.admin });

test("the admin's number cards open the lists behind them", async ({ page }) => {
  const card = (name: string) =>
    page.getByRole("region", { name: "Key figures" }).getByRole("link", { name });

  for (const [label, role, other] of [
    ["Students", "Student", "Teacher"],
    ["Teachers", "Teacher", "Student"],
  ] as const) {
    await page.goto("/admin");
    const count = await card(label).locator('[data-slot="stat-value"]').innerText();
    const shots = process.env.E2E_SHOTS;
    if (shots) {
      await card(label).hover();
      await page.screenshot({ path: `${shots}/admin-cards.png` });
    }
    await card(label).click();
    await expect(page.getByRole("heading", { name: label, level: 1 })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Role" })).toHaveValue(role.toUpperCase());
    // Only that role, and as many as the card said (the list shows up to 25 a page).
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows).toHaveCount(Math.min(Number(count), 25) + 1);
    await expect(rows.getByRole("cell", { name: role, exact: true })).not.toHaveCount(0);
    await expect(rows.getByRole("cell", { name: other, exact: true })).toHaveCount(0);
    if (shots) await page.screenshot({ path: `${shots}/admin-list-${role}.png` });
  }

  // From one list back to the dashboard and into the other: the filter follows.
  await page.getByRole("link", { name: "Overview" }).click();
  await card("Students").click();
  await expect(page.getByRole("heading", { name: "Students", level: 1 })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Role" })).toHaveValue("STUDENT");

  for (const [label, url] of [
    ["Courses", /\/admin\/subjects$/],
    ["Batches", /\/admin\/groups$/],
    ["Unverified accounts", /\/admin\/users\?status=UNVERIFIED$/],
  ] as const) {
    await page.goto("/admin");
    await card(label).click();
    await expect(page).toHaveURL(url);
  }
});
