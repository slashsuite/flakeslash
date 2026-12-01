import { GitHubApiError } from "@hackcove/flakeslash-engine";
import { asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { json, runsOf, runsPath } from "../../../../packages/engine/test/github-fake.ts";
import type { BatchDb } from "#/db/d1-store.ts";
import type { Db } from "#/db/db.ts";
import { appMeta, organisations, repos } from "#/db/schema.ts";
import { testDb } from "#/db/test-db.ts";
import { parseBatch, repoErrorOf, SCAN_BATCH_KEY } from "./health.ts";
import {
  ACME,
  acme,
  appRoutes,
  at,
  batch,
  history,
  installation,
  ONE,
  stubGitHub,
  tokenPath,
  TWO,
} from "./test-app.ts";

const refused = () => json({ message: "Resource not accessible by integration" }, { status: 403 });

async function repoRows(db: BatchDb) {
  const q: Db = db;
  return q
    .select({ name: repos.name, lastError: repos.lastError, lastErrorAt: repos.lastErrorAt })
    .from(repos)
    .orderBy(asc(repos.name));
}

async function orgRow(db: BatchDb, id: number) {
  const q: Db = db;
  const [row] = await q
    .select({ installError: organisations.installError, at: organisations.installErrorAt })
    .from(organisations)
    .where(eq(organisations.id, id));
  return row;
}

async function batchState(db: BatchDb) {
  const q: Db = db;
  const [row] = await q.select().from(appMeta).where(eq(appMeta.key, SCAN_BATCH_KEY));
  return parseBatch(row?.value);
}

describe("scan health: a repo's last error", () => {
  it("stores no-actions-read for a refused runs listing, and still scans the next repo", async () => {
    const db = testDb();
    const routes = history();
    const kept = routes[runsPath(ONE)];
    routes[runsPath(ONE)] = refused;
    const gh = acme(routes);
    const run = batch(db, gh.fetch);
    const result = await run.done;

    expect(result.scanned.map((turn) => turn.name)).toEqual([ONE, TWO]);
    expect(run.lines).toContain(
      `scan of ${ONE} failed: GitHub answered 403 for https://api.github.com${runsPath(ONE)}`,
    );
    expect(await repoRows(db)).toEqual([
      { name: ONE, lastError: "no-actions-read", lastErrorAt: at(0).toISOString() },
      { name: TWO, lastError: null, lastErrorAt: null },
    ]);

    // Access granted: the next turn on the repo clears it.
    if (kept === undefined) throw new Error("history() lists no runs for acme/one");
    routes[runsPath(ONE)] = kept;
    await batch(db, gh.fetch, { now: at(1) }).done;
    expect(await repoRows(db)).toEqual([
      { name: ONE, lastError: null, lastErrorAt: null },
      { name: TWO, lastError: null, lastErrorAt: null },
    ]);
  });

  it("stores any other failure as failed, with the start of its message", async () => {
    const db = testDb();
    const routes = history();
    // A 400 is not retried, unlike a 5xx.
    routes[runsPath(TWO)] = () => json({}, { status: 400 });
    await batch(db, acme(routes).fetch).done;

    const [, two] = await repoRows(db);
    expect(two?.lastError).toBe(
      `failed: GitHub answered 400 for https://api.github.com${runsPath(TWO)}`,
    );
  });

  it("names the kind of each error, and keeps 200 characters of an unknown one", () => {
    expect(repoErrorOf(new GitHubApiError(403, "u"))).toBe("no-actions-read");
    expect(repoErrorOf(new GitHubApiError(404, "u"))).toBe("no-actions-read");
    expect(repoErrorOf(new GitHubApiError(502, "u"))).toBe("failed: GitHub answered 502 for u");
    expect(repoErrorOf(new Error("x".repeat(500)))).toBe(`failed: ${"x".repeat(200)}`);
    expect(repoErrorOf("plain")).toBe("failed: plain");
  });
});

describe("scan health: an installation the batch skipped", () => {
  const BETA = 202;
  const beta = { 8: ["Beta/app"] };
  const routesWith = (acmeExtra: Parameters<typeof installation>[3]) => ({
    ...history(),
    [runsPath("beta/app")]: runsOf(),
    ...appRoutes([installation(7, ACME, "Acme", acmeExtra), installation(8, BETA, "Beta")]),
  });

  it("stores suspended, still mints the other installations' tokens, and clears it once live", async () => {
    const db = testDb();
    const live = stubGitHub(routesWith({}), { 7: ["Acme/One", "Acme/Two"], ...beta });
    await batch(db, live.fetch).done;

    const suspended = stubGitHub(routesWith({ suspended_at: "2026-11-01T00:00:00Z" }), beta);
    const result = await batch(db, suspended.fetch, { now: at(1) }).done;
    expect(result.scanned.map((turn) => turn.name)).toEqual(["beta/app"]);
    expect(suspended.gh.paths).toContain(tokenPath(8));
    expect(await orgRow(db, ACME)).toEqual({ installError: "suspended", at: at(1).toISOString() });
    expect(await orgRow(db, BETA)).toEqual({ installError: null, at: null });

    await batch(db, live.fetch, { now: at(2) }).done;
    expect(await orgRow(db, ACME)).toEqual({ installError: null, at: null });
  });

  it("stores no-token when the installation's token cannot be minted", async () => {
    const db = testDb();
    const routes = routesWith({});
    await batch(db, stubGitHub(routes, { 7: ["Acme/One"], ...beta }).fetch).done;

    routes[tokenPath(7)] = json({ message: "Not Found" }, { status: 404 });
    const gone = stubGitHub(routes, beta);
    const result = await batch(db, gone.fetch, { now: at(1) }).done;
    expect(result.scanned.map((turn) => turn.name)).toEqual(["beta/app"]);
    expect(await orgRow(db, ACME)).toEqual({ installError: "no-token", at: at(1).toISOString() });
  });

  it("stores nothing for the installations left when the batch's budget runs out", async () => {
    const db = testDb();
    const routes = routesWith({});
    const covered = { 7: ["Acme/One"], ...beta };
    await batch(db, stubGitHub(routes, covered).fetch).done;

    // The listing, Acme's token and Acme's repos: Beta's token meets the spent budget's 403.
    const run = batch(db, stubGitHub(routes, covered).fetch, { now: at(1), budget: 3 });
    await run.done;
    expect(run.lines).toContain(
      "skipped installation 8 (Beta): GitHub POST /app/installations/8/access_tokens: 403 " +
        '{"message":"API rate limit exceeded (the batch\'s budget)"}',
    );
    expect(await orgRow(db, ACME)).toEqual({ installError: null, at: null });
    expect(await orgRow(db, BETA)).toEqual({ installError: null, at: null });
  });

  it.each([
    [
      "a rate limit",
      () =>
        json(
          { message: "API rate limit exceeded" },
          { status: 403, headers: { "x-ratelimit-remaining": "0" } },
        ),
    ],
    ["an outage", () => json({ message: "Service Unavailable" }, { status: 503 })],
  ])("stores nothing when the token meets %s", async (_, reply) => {
    const db = testDb();
    const routes = routesWith({});
    await batch(db, stubGitHub(routes, { 7: ["Acme/One"], ...beta }).fetch).done;

    routes[tokenPath(8)] = reply;
    const result = await batch(db, stubGitHub(routes, { 7: ["Acme/One"] }).fetch, { now: at(1) })
      .done;
    expect(result.scanned.map((turn) => turn.name)).toEqual([ONE]);
    expect(await orgRow(db, BETA)).toEqual({ installError: null, at: null });
  });
});

describe("scan health: the batch's state", () => {
  it("records each batch that ran, and the one that could not list the installations", async () => {
    const db = testDb();
    await batch(db, acme(history()).fetch).done;
    expect(await batchState(db)).toEqual({ at: at(0).toISOString(), error: null });

    const down = stubGitHub({ "/app/installations?per_page=100": json({}, { status: 503 }) }, {});
    const result = await batch(db, down.fetch, { now: at(1) }).done;
    expect(result.stop).toBe("no-installations");
    expect(await batchState(db)).toEqual({
      at: at(1).toISOString(),
      error: "no-installations-list",
    });
  });

  it("reads no state from a missing or malformed value", () => {
    expect(parseBatch(undefined)).toBeNull();
    expect(parseBatch("not json")).toBeNull();
    expect(parseBatch("[]")).toBeNull();
    expect(parseBatch('{"error":null}')).toBeNull();
    expect(parseBatch('{"at":"2026-12-01T00:00:00Z","error":"odd"}')).toEqual({
      at: "2026-12-01T00:00:00Z",
      error: null,
    });
  });
});
