import { expect, test } from "@playwright/test";
import { snapshot } from "@slashsuite/pixelslash-playwright";
import { open } from "./ready.ts";

// The signed-out home page: no session, whatever the project's storageState.
test.use({ storageState: { cookies: [], origins: [] } });

test("the home page renders", async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await open(page, "/");
  await expect(page.getByRole("heading", { level: 1, name: "FlakeSlash" })).toBeVisible();
  await expect(page.getByText("Something went wrong")).toBeHidden();
  expect(pageErrors.map((error) => error.message)).toEqual([]);
  // One shot per project: the desktop and phone viewports land as two variants of "home".
  await snapshot(page, "home");
});
