import { type Page, expect, test } from "@playwright/test";
import { open } from "./ready.ts";

// The catalogue `e2e/seed.ts` writes: e2e-acme holds issues A to D, e2e-empty holds none.
const A = "A: checkout total rounds the wrong way";
const B = "B: search waits on a stale index";
const C = "C: lint rule on unused imports";
const D = "D: build cache misses on the runner";

const section = (page: Page, login: string) =>
  page.getByRole("region", { name: login, exact: true });

test("each organisation lists its flake candidates in rank order", async ({ page }) => {
  await open(page, "/");
  const acme = section(page, "e2e-acme");
  // A row reads its name, then its facts.
  await expect(acme.getByText(/^[A-D]: /)).toHaveText([new RegExp(`^${A}`), new RegExp(`^${B}`)]);
  await expect(acme.getByText("Flaky", { exact: true })).toHaveCount(2);
  await expect(acme.getByText(C)).toBeHidden();
  await expect(acme.getByText(D)).toBeHidden();
  await expect(acme.getByText("1 failing issue is not a flake candidate.")).toBeVisible();

  const empty = section(page, "e2e-empty");
  await expect(empty.getByText("No flake candidates in the last 30 days.")).toBeVisible();
});

test("a dismissed issue is hidden until asked for, then listed by name without a rank", async ({
  page,
  isMobile,
}) => {
  // A layout check at a desktop width (rule 7: layout belongs to the visual check). It moves to
  // PixelSlash once PixelSlash shoots the signed-in dashboard; today it shoots only the signed-out home.
  // It sets its own width, so a phone run would repeat the desktop one.
  test.skip(isMobile, "sets a desktop width");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/");
  const acme = section(page, "e2e-acme");
  await test.step("show the dismissed issue", async () => {
    await expect(acme.getByText(D)).toBeHidden();
    const orgBox = await acme.boundingBox();
    const showBox = await acme.getByRole("link", { name: "Show dismissed (1)" }).boundingBox();
    expect(showBox?.width).toBeLessThan((orgBox?.width ?? 0) / 2);
    await acme.getByRole("link", { name: "Show dismissed (1)" }).click();
    await expect(page).toHaveURL("/?dismissed=1");

    const dismissed = acme.getByRole("region", { name: "Dismissed" });
    await expect(acme.getByRole("heading", { level: 3, name: "Dismissed" })).toBeVisible();
    await expect(acme.getByRole("heading", { level: 2, name: "Dismissed" })).toHaveCount(0);
    await expect(dismissed.getByText(D)).toBeVisible();
    await expect(dismissed).not.toContainText(/\b[0-9]\b/);
  });
  await test.step("hide it again", async () => {
    await acme.getByRole("link", { name: "Hide dismissed" }).click();
    await expect(page).toHaveURL("/");
    await expect(acme.getByText(D)).toBeHidden();
  });
});

test("the signed-in page has no sideways scroll", async ({ page }) => {
  await open(page, "/");
  await expect(section(page, "e2e-acme").getByText(A)).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
});

test("each organisation says when it was last scanned, and what stops its scan", async ({
  page,
}) => {
  await open(page, "/");
  const acme = section(page, "e2e-acme");
  await expect(acme.getByText("Last scanned 1 hour ago.")).toBeVisible();
  await expect(
    acme.getByText(
      "FlakeSlash cannot read Actions in e2e-acme/web. Give the App Actions read access.",
    ),
  ).toBeVisible();

  const empty = section(page, "e2e-empty");
  await expect(empty.getByText(/^Last scanned \d+ minutes ago\.$/)).toBeVisible();
  await expect(empty.getByText("cannot read Actions in")).toHaveCount(0);
  // The last batch ran as the seed was written, so the scan as a whole is fine.
  await expect(page.getByText("Scanning has not run since")).toHaveCount(0);
  await expect(page.getByText("The last scan could not run.")).toHaveCount(0);
});
