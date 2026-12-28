// Compare the actual prebuilt Worker to the pre-migration contract retained for
// Wrangler migrations and type generation. Run after both builds, before preview or deploy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOST, STUB_PORT } from "./e2e/ports.ts";

import previous from "./wrangler.d1.json";
const e2e = process.env["FLAKESLASH_E2E"] === "1";
const target = e2e ? previous.env.e2e : previous;
const root = ".cloudflare/output/v1/workers/default";
const output: unknown = JSON.parse(readFileSync(root + "/worker.config.json", "utf8"));
assert.ok(output && typeof output === "object" && "manifest" in output);
const { manifest, ...actual } = output;
assert.ok(manifest && typeof manifest === "object" && "mainModule" in manifest);
const [db] = target.d1_databases;
assert.ok(db);
assert.equal(db.migrations_dir, "drizzle");
const stub = `http://${HOST}:${STUB_PORT}`;
const vars = {
  ...target.vars,
  ...(e2e
    ? {
        GITHUB_OAUTH_BASE: stub,
        GITHUB_API_BASE: stub,
        GITHUB_APP_CLIENT_ID: "e2e-client",
        GITHUB_APP_CLIENT_SECRET: "e2e-secret",
        TOKEN_KEY: "Zmxha2VzbGFzaC1lMmUtdGVzdC1rZXktbm90LXJlYWw=",
      }
    : {}),
};
assert.deepEqual(actual, {
  name: previous.name + (e2e ? "-e2e" : ""),
  compatibilityDate: previous.compatibility_date,
  compatibilityFlags: previous.compatibility_flags,
  observability: previous.observability,
  workersDev: false,
  domains: target.routes.map((route) => {
    assert.equal(route.custom_domain, true);
    return route.pattern;
  }),
  triggers: target.triggers.crons.map((schedule) => ({ type: "scheduled", schedule })),
  env: {
    [db.binding]: { type: "d1", name: db.database_name, id: db.database_id },
    ...Object.fromEntries(
      Object.entries(vars).map(([name, value]) => [
        name,
        { type: typeof value === "string" ? "text" : "json", value },
      ]),
    ),
    ...Object.fromEntries(target.secrets.required.map((name) => [name, { type: "secret" }])),
  },
});
assert.equal(manifest.mainModule, "index.js");
const map: unknown = JSON.parse(readFileSync(root + "/bundle/index.js.map", "utf8"));
assert.ok(map && typeof map === "object" && "sources" in map && Array.isArray(map.sources));
assert.ok(
  map.sources.some(
    (source: unknown) => typeof source === "string" && source.endsWith("/" + previous.main),
  ),
);
