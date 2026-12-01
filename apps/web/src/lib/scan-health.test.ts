import { describe, expect, it } from "vitest";
import {
  batchNotice,
  orgNotices,
  scannedText,
  timeAgo,
  utcTime,
  type OrgHealth,
} from "./scan-health.ts";

const NOW = "2026-12-01T12:00:00.000Z";
const minus = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const MIN = 60 * 1000;

const healthy: OrgHealth = {
  lastScanAt: minus(5 * MIN),
  installError: null,
  actionsRepos: [],
  failedRepos: [],
};

describe("scan health text", () => {
  it("words a time against now", () => {
    expect(timeAgo(minus(30 * 1000), NOW)).toBe("just now");
    expect(timeAgo(minus(-MIN), NOW)).toBe("just now");
    expect(timeAgo(minus(MIN), NOW)).toBe("1 minute ago");
    expect(timeAgo(minus(59 * MIN), NOW)).toBe("59 minutes ago");
    expect(timeAgo(minus(3 * 60 * MIN), NOW)).toBe("3 hours ago");
    expect(timeAgo(minus(49 * 60 * MIN), NOW)).toBe("2 days ago");
    expect(utcTime("2026-12-01T01:05:59.000Z")).toBe("2026-12-01 01:05 UTC");
  });

  it("says when an organisation was last scanned, or that it has not been", () => {
    expect(scannedText(healthy, NOW)).toBe("Last scanned 5 minutes ago.");
    expect(scannedText({ ...healthy, lastScanAt: null }, NOW)).toBe("Not scanned yet.");
    expect(orgNotices(healthy)).toEqual([]);
  });

  it("names the repos the App cannot read Actions in, and the ones whose scan failed", () => {
    expect(orgNotices({ ...healthy, actionsRepos: ["acme/web"] })).toEqual([
      "FlakeSlash cannot read Actions in acme/web. Give the App Actions read access.",
    ]);
    expect(
      orgNotices({
        ...healthy,
        actionsRepos: ["acme/a", "acme/b", "acme/c"],
        failedRepos: ["acme/d"],
      }),
    ).toEqual([
      "FlakeSlash cannot read Actions in acme/a, +2 more. Give the App Actions read access.",
      "Scanning acme/d failed on its last try.",
    ]);
    expect(orgNotices({ ...healthy, failedRepos: ["acme/d", "acme/e"] })).toEqual([
      "Scanning acme/d, +1 more, failed on its last try.",
    ]);
  });

  it("puts a skipped installation before its repos", () => {
    const stale = { ...healthy, actionsRepos: ["acme/web"] };
    expect(orgNotices({ ...stale, installError: "suspended" })).toEqual([
      "The GitHub App installation is suspended.",
    ]);
    expect(orgNotices({ ...stale, installError: "no-token" })).toEqual([
      "FlakeSlash could not get a token for this installation; it may have been removed.",
    ]);
    expect(orgNotices({ ...stale, installError: "no-access" })).toEqual([
      "GitHub refused FlakeSlash access to this installation. Check the App's permissions.",
    ]);
  });

  it("says when the scan stopped running or its last batch could not run", () => {
    expect(batchNotice(null, NOW)).toBeNull();
    expect(batchNotice({ at: minus(10 * MIN), error: null }, NOW)).toBeNull();
    expect(batchNotice({ at: minus(30 * MIN), error: null }, NOW)).toBeNull();
    expect(batchNotice({ at: "2026-12-01T11:29:00.000Z", error: null }, NOW)).toBe(
      "Scanning has not run since 2026-12-01 11:29 UTC.",
    );
    expect(batchNotice({ at: minus(5 * MIN), error: "no-installations-list" }, NOW)).toBe(
      "The last scan could not run.",
    );
    expect(batchNotice({ at: minus(40 * MIN), error: "failed" }, NOW)).toBe(
      "Scanning has not run since 2026-12-01 11:20 UTC.",
    );
  });
});
