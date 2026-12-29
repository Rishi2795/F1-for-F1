import { expect, test } from "@playwright/test";

test("the content security policy is enforced and no page breaks it", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()); });
  for (const path of ["/", "/forecast", "/race/2026/9", "/race/2026/9/lab", "/simulation", "/news", "/drivers", "/season/2026"]) {
    const response = await page.goto(path, { waitUntil: "networkidle" });
    expect(response?.headers()["content-security-policy"], path).toContain("default-src 'none'");
  }
  expect(violations).toEqual([]);
  // and it really bites: a script from elsewhere does not run
  const ran = await page.evaluate(() => new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "data:text/javascript,window.injected=1";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.append(s);
  }));
  expect(ran).toBe(false);
});
