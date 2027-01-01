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
  const { raced, seasons } = await (await request.get("/data/seasons.json")).json();
  const season = (raced ?? seasons)[0];
  const { races } = await (await request.get(`/data/seasons/${season}/races.json`)).json();
  const last = races.filter((r: { data_status: string }) => r.data_status === "ok").at(-1);
  for (const path of [`/race/${season}/${last.round}`, `/race/${season}/${last.round}/lab`]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(last.event_name, { ignoreCase: true });
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
});

test("everything comes from the site itself", async ({ page }) => {
  const elsewhere: string[] = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType()) && !r.url().startsWith("http://127.0.0.1")) elsewhere.push(r.url());
  });
  for (const path of ["/", "/standings", "/forecast", "/simulation"]) await page.goto(path, { waitUntil: "networkidle" });
  expect(elsewhere).toEqual([]);
});

test("a race that does not exist, or has not been run, says so instead of breaking", async ({ page }) => {
  await page.goto("/race/2024/40");
  await expect(page.getByRole("alert")).toContainText("Race 2024 round 40 is not available.");
  await page.route("**/data/seasons/2024/races.json", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.races.push({ ...body.races[0], round: 39, data_status: "scheduled" });
    await route.fulfill({ response, json: body });
  });
  await page.goto("/race/2024/39");
  await expect(page.getByRole("alert")).toContainText("This race hasn't happened yet");
  await page.goto("/driver/ZZZ");
  await expect(page.getByRole("alert")).toBeVisible();
});
