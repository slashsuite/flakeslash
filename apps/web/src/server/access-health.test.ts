import { eq } from "drizzle-orm";
import { afterEach, describe, expect, test, vi } from "vitest";
import { appMeta, organisations, repos } from "#/db/schema.ts";
import { stubGithub } from "#/test/github-fetch.ts";
import { ACME, ADA_ORG, NOW, notFound, perms, viewer } from "#/test/viewer.ts";
import { healthFor, scanBatchFor } from "./access.ts";

afterEach(() => vi.unstubAllGlobals());

const repo = (name: string, scannedAt: string | null, lastError: string | null = null) => ({
  orgId: ACME,
  name,
  addedAt: NOW,
  scannedAt,
  lastError,
  lastErrorAt: lastError === null ? null : scannedAt,
});

describe("healthFor", () => {
  test("gives the last scan, the installation's error and the failing repos the person can read", async () => {
    const v = await viewer();
    await v.db
      .update(organisations)
      .set({ installError: "no-token", installErrorAt: NOW })
      .where(eq(organisations.id, ACME));
    await v.db
      .insert(repos)
      .values([
        repo("acme/app", "2026-11-15T00:20:00Z"),
        repo("acme/web", "2026-11-15T00:05:00Z", "no-actions-read"),
        repo("acme/docs", "2026-11-15T00:06:00Z", "no-actions-read"),
        repo("acme/secret", "2026-11-15T00:30:00Z", "no-actions-read"),
        repo("acme/api", "2026-11-15T00:10:00Z", "failed: GitHub answered 400"),
        repo("acme/new", null),
      ]);
    await v.db.insert(appMeta).values({
      key: "scan_batch",
      value: JSON.stringify({ at: "2026-11-15T00:30:00Z", error: null }),
    });
    const calls = stubGithub({
      "GET /repos/acme/web": () => perms(true, false),
      "GET /repos/acme/docs": () => perms(true, false),
      "GET /repos/acme/api": () => perms(true, false),
      "GET /repos/acme/secret": notFound,
    });

    expect(await healthFor(v, ACME)).toEqual({
      lastScanAt: "2026-11-15T00:30:00Z",
      installError: "no-token",
      actionsRepos: ["acme/docs", "acme/web"],
      failedRepos: ["acme/api"],
    });
    expect(await scanBatchFor(v)).toEqual({ at: "2026-11-15T00:30:00Z", error: null });
    // Only the failing repos' permissions are asked for.
    expect(calls).toHaveLength(4);
  });

  test("is empty for an organisation not scanned yet, and there is no batch before the first", async () => {
    const v = await viewer();
    expect(await healthFor(v, ADA_ORG)).toEqual({
      lastScanAt: null,
      installError: null,
      actionsRepos: [],
      failedRepos: [],
    });
    expect(await scanBatchFor(v)).toBeNull();
  });
});
