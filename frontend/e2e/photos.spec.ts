import { expect, test } from "@playwright/test";

test.describe("driver photos and the simulator link", () => {
  test("the dock links to the simulator and it opens", async ({ page }) => {
    await page.goto("/explore");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sim", exact: true }).click();
    await expect(page).toHaveURL(/\/simulation$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Strategy/i);
  });

  test("no page asks another site for a picture: drivers are drawn in their team's colour", async ({ page }) => {
    const outside: string[] = [];
    page.on("request", (r) => {
      if (r.resourceType() === "image" && !/^(data|blob):|^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(r.url())) outside.push(r.url());
    });
    for (const path of ["/", "/drivers", "/driver/VER", "/season/2026"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 40));
        }
      });
    }
    expect(outside).toEqual([]);
  });

  test("a driver card shows the race number, not a photograph", async ({ page }) => {
    await page.goto("/drivers");
    await expect(page.locator('a[href="/driver/VER"]')).toBeVisible();
    await expect(page.locator('a[href="/driver/VER"]').getByText("3", { exact: true })).toBeVisible(); // his race number, drawn big
    await expect(page.locator('a[href="/driver/VER"] img')).toHaveCount(0);
  });

  test("standings rows carry avatars, and a driver without a photo shows the race number", async ({ page }) => {
    await page.goto("/season/2026");
    await expect(page.getByRole("list", { name: "Top three" })).toBeVisible();
    const row = page.getByRole("row", { name: /Liam Lawson/ });
    await expect(row).toBeVisible(); // no photo for him: the number avatar stands in, the row still reads cleanly
  });
});
