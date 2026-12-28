import { bindings, defineConfig, triggers } from "cf/config";
import { HOST, STUB_PORT } from "./e2e/ports.ts";

const e2e = process.env["FLAKESLASH_E2E"] === "1";
const port = process.env["FLAKESLASH_E2E_STUB_PORT"];
if (
  e2e !== (process.env["CLOUDFLARE_ENV"] === "e2e") ||
  (e2e ? port !== String(STUB_PORT) : port !== undefined)
) {
  throw new Error("The GitHub stand-in requires the isolated e2e environment and stub port");
}
const stub = `http://${HOST}:${STUB_PORT}`;

export default defineConfig({
  worker: {
    name: e2e ? "flakeslash-web-e2e" : "flakeslash-web",
    compatibilityDate: "2025-09-02",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/server.ts",
    observability: { enabled: true },
    workersDev: false,
    domains: e2e ? [] : ["flakeslash.slashslash.build"],
    triggers: e2e
      ? []
      : [
          triggers.scheduled({ schedule: "5,15,25,35,45,55 * * * *" }),
          triggers.scheduled({ schedule: "30 3 * * *" }),
        ],
    env: {
      DB: bindings.d1({
        name: "flakeslash",
        id: e2e ? "00000000-0000-0000-0000-000000000000" : "4a8f9147-cba1-4040-925b-2f90ccff31a9",
      }),
      GITHUB_APP_CLIENT_ID: bindings.text(e2e ? "e2e-client" : "Iv23liA7FCdQbymsYJy5"),
      GITHUB_OAUTH_BASE: bindings.text(e2e ? stub : "https://github.com"),
      GITHUB_API_BASE: bindings.text(e2e ? stub : "https://api.github.com"),
      GITHUB_APP_ID: bindings.text(e2e ? "" : "5771126"),
      // One batch's bounds, sized for Workers Paid: 10,000 subrequests and 1,000 D1 queries per invocation
      // (a db.batch() counts as one query), and 30 seconds of CPU for a Cron Trigger that runs more often
      // than once an hour, as this one does (read from Workers Logs after a deploy).
      // SCAN_REQUEST_BUDGET counts every GitHub request. SCAN_REPOS_PER_BATCH and SCAN_D1_CAP bound the
      // D1 statements, which the request budget does not: the batch's D1 handle refuses a statement past
      // the cap (src/scan/d1-cap.ts, 950 when unset), counting every statement, batched or not, which is
      // stricter than Cloudflare's count of a batch as one. The scan in progress stops there, and the next
      // batch carries on. Measured in src/scan/hourly-bounds.test.ts at these values:
      //   20 repos with nothing new: 23 requests, 184 statements;
      //   discovery of an installation with 21 repos, then its first 20: 23 requests, 185 statements;
      //   a batch that reads new logs meets the cap: 160 runs of logs left (three tests a log) run 984
      //   statements uncapped, and stop at 950 with 183 requests;
      //   a backfill of 200 runs in each of 2 repos lands every log in 7 batches, the budget ending 6;
      //   a busy repo's 90 days (5,700 runs, every 20th failed) is stored in 71 batches, just under 12
      //   hours at six batches an hour, and the 72nd finds nothing new;
      //   one passing attempt of 1,000 jobs is written in full in 15 requests and 214 statements; a probe
      //   run outside the suite puts the most one attempt fitting a batch at 4,680 jobs (949 statements).
      // Each batch also writes its state (src/scan/health.ts, one statement and one row), and one more
      // statement for each repo whose scan failed or installation it skipped.
      // GitHub requests and D1 queries together stay far under the 10,000 subrequests, so the live check
      // reads Workers Logs for CPU and the request count. Discovery runs first, two requests and two
      // statements per installation: past about 99 installations it spends the whole budget.
      SCAN_REQUEST_BUDGET: bindings.json(200),
      SCAN_REPOS_PER_BATCH: bindings.json(20),
      SCAN_D1_CAP: bindings.json(950),
      GITHUB_APP_CLIENT_SECRET: e2e ? bindings.text("e2e-secret") : bindings.secret(),
      TOKEN_KEY: e2e
        ? bindings.text("Zmxha2VzbGFzaC1lMmUtdGVzdC1rZXktbm90LXJlYWw=")
        : bindings.secret(),
      ...(e2e ? {} : { GITHUB_APP_PRIVATE_KEY: bindings.secret() }),
    },
  },
});
