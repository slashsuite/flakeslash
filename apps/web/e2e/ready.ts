import { type Page, expect } from "@playwright/test";

/**
 * Opens `path` and waits until React has hydrated it (the root layout marks `<html data-hydrated>`), so a
 * click lands on a live page and no spec waits on the network going quiet.
 */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("html[data-hydrated]")).toBeAttached();
}
