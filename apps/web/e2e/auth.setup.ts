import { type Browser, expect, test as setup } from "@playwright/test";
import { open } from "./ready.ts";

// The only place that drives the sign-in form. It signs in through the GitHub stand-in
// (e2e/github-stub.ts), which answers as e2e-octocat, and saves the session for the specs.

async function signInAndSave(browser: Browser, path: string): Promise<void> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await open(page, "/");
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByText("Signed in as e2e-octocat")).toBeVisible();
  await context.storageState({ path });
  await context.close();
}

setup("sign in", async ({ browser }) => {
  await signInAndSave(browser, ".wrangler/e2e/signed-in.json");
  // Signing out ends the session on the server, so each project's sign-out spec gets one of its own.
  await Promise.all(
    ["desktop", "phone"].map((project) =>
      signInAndSave(browser, `.wrangler/e2e/sign-out-${project}.json`),
    ),
  );
});
