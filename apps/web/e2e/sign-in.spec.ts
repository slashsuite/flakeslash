import { expect, test } from "@playwright/test";
import { open } from "./ready.ts";

// A session of this project's own (auth.setup.ts), since signing out ends it on the server.
test.use({
  storageState: async ({ isMobile }, use) =>
    use(`.wrangler/e2e/sign-out-${isMobile ? "phone" : "desktop"}.json`),
});

test("sign out", async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await open(page, "/");
  await expect(page.getByText("Signed in as e2e-octocat")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "FlakeSlash" })).toBeVisible();
  await expect(page.getByText("Signed in as")).toBeHidden();
  await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
  expect(pageErrors.map((error) => error.message)).toEqual([]);
});
