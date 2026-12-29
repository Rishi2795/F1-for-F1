import { expect, test } from "@playwright/test";

/** Every page opens without an error on the data that is about to be published. Nothing here names a race or a driver, so it holds in
 *  mid-season, in the winter break and in a new season before its first race. */
const PAGES = ["/", "/schedule", "/explore", "/standings", "/drivers", "/ratings", "/forecast", "/duels", "/team-pace", "/watch", "/circuits", "/news", "/play", "/my", "/simulation", "/pitwall", "/methodology"];

for (const path of PAGES) {
  test(`${path} works`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0); // the error panel
    expect(errors).toEqual([]);
  });
}

test("the latest race opens, and so does its lab", async ({ page, request }) => {
  const api = process.env.E2E_API as string;
  const { raced, seasons } = await (await request.get(`${api}/seasons`)).json();
  const season = (raced ?? seasons)[0];
  const { races } = await (await request.get(`${api}/seasons/${season}/races`)).json();
  const last = races.filter((r: { data_status: string }) => r.data_status === "ok").at(-1);
  for (const path of [`/race/${season}/${last.round}`, `/race/${season}/${last.round}/lab`]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(last.event_name, { ignoreCase: true });
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
});
