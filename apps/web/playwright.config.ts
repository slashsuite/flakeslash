import { defineConfig, devices } from "@playwright/test";
import { APP_PORT, HOST, STUB_PORT } from "./e2e/ports.ts";

// Set only for the post-deploy smoke: it runs against the deployed host and starts no local server.
const SMOKE_BASE_URL = process.env["SMOKE_BASE_URL"];
const APP_URL = `http://${HOST}:${APP_PORT}`;

// Every spec but the smoke, signed in by the `setup` project (e2e/auth.setup.ts).
const signedIn = {
  dependencies: ["setup"],
  testIgnore: /smoke\.spec\.ts/,
};

// Happy paths only, against a local test build on a fresh local D1 (`.wrangler/e2e`) seeded by
// `e2e/seed.ts`, signing in through a GitHub stand-in. Every spec runs on a desktop and a phone
// viewport, both Chromium. With SMOKE_BASE_URL the config runs only the `smoke` project
// (e2e/smoke.spec.ts) against that host.
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "../../scripts/test-tmp-scope.ts",
  forbidOnly: !!process.env["CI"],
  retries: 0,
  reporter: process.env["CI"] ? [["github"], ["html", { open: "never" }]] : "list",
  // One local D1 holds every spec's rows: concurrent writers fail with SQLITE_BUSY.
  workers: 1,
  // The app is dark only, and the PixelSlash shots take their theme name from this.
  use: { baseURL: APP_URL, colorScheme: "dark", trace: "retain-on-failure" },
  projects: SMOKE_BASE_URL
    ? [{ name: "smoke", testMatch: /smoke\.spec\.ts/, use: { baseURL: SMOKE_BASE_URL } }]
    : [
        { name: "setup", testMatch: /auth\.setup\.ts/ },
        {
          name: "desktop",
          ...signedIn,
          use: { ...devices["Desktop Chrome"], storageState: ".wrangler/e2e/signed-in.json" },
        },
        {
          name: "phone",
          ...signedIn,
          use: {
            ...devices["iPhone 15"],
            browserName: "chromium",
            storageState: ".wrangler/e2e/signed-in.json",
          },
        },
      ],
  ...(SMOKE_BASE_URL
    ? {}
    : {
        webServer: [
          {
            command: "bun e2e/github-stub.ts",
            env: { FLAKESLASH_E2E_STUB_PORT: String(STUB_PORT) },
            url: `http://${HOST}:${STUB_PORT}/health`,
            reuseExistingServer: false,
          },
          {
            command: [
              "rm -rf .wrangler/e2e",
              "mkdir -p .wrangler/e2e/tmp",
              "bun run build",
              "wrangler d1 --config wrangler.d1.json migrations apply DB --local --env e2e --persist-to .wrangler/e2e",
              "bun e2e/seed.ts .wrangler/e2e/seed.sql",
              "wrangler d1 --config wrangler.d1.json execute DB --local --env e2e --persist-to .wrangler/e2e --file .wrangler/e2e/seed.sql",
              `vite preview --host ${HOST} --port ${APP_PORT} --strictPort`,
            ].join(" && "),
            env: {
              FLAKESLASH_E2E: "1",
              FLAKESLASH_E2E_STUB_PORT: String(STUB_PORT),
              CLOUDFLARE_ENV: "e2e",
              // The web server starts before `globalSetup` scopes TMPDIR, so it gets its own under
              // .wrangler/e2e, which the next run clears: miniflare and wrangler leave nothing in /tmp.
              TMPDIR: ".wrangler/e2e/tmp",
            },
            url: APP_URL,
            reuseExistingServer: false,
            timeout: 300_000,
          },
        ],
      }),
});
