/**
 * The words the home page uses for the scan's health (`src/scan/health.ts` stores it). Times are
 * worded against the server's `now`, so the server and the browser render the same text.
 */

/** One organisation's health as a person may see it (`healthFor` in `src/server/access.ts`). */
export interface OrgHealth {
  /** ISO 8601: the latest `scanned_at` of its repos. Null when none has been scanned. */
  lastScanAt: string | null;
  /** `suspended`, `no-token` or `no-access` when the last batch skipped its installation. */
  installError: string | null;
  /** Repos the App cannot read Actions in, sorted. */
  actionsRepos: string[];
  /** Repos whose last scan failed another way, sorted. */
  failedRepos: string[];
}

/** The scan's last batch, as `src/scan/health.ts` stores it. */
export interface BatchHealth {
  at: string;
  error: string | null;
}

/** A batch runs every 10 minutes: past this, at least two have not run. */
const STALE_AFTER_MS = 30 * 60 * 1000;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const relative = new Intl.RelativeTimeFormat("en", { numeric: "always" });

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function timeAgo(at: string, now: string): string {
  const ms = Date.parse(now) - Date.parse(at);
  if (!(ms >= MINUTE)) return "just now";
  if (ms < HOUR) return relative.format(-Math.floor(ms / MINUTE), "minute");
  if (ms < DAY) return relative.format(-Math.floor(ms / HOUR), "hour");
  return relative.format(-Math.floor(ms / DAY), "day");
}

/** "2026-12-01 01:05 UTC". */
export function utcTime(at: string): string {
  const iso = new Date(at).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** The first repo, and how many more: "acme/web" or "acme/web, +2 more". */
function reposText(repos: string[]): string {
  const [first = "", ...rest] = repos;
  return rest.length > 0 ? `${first}, +${rest.length} more` : first;
}

/** The line under an organisation's heading: when it was last scanned. */
export function scannedText(health: OrgHealth, now: string): string {
  return health.lastScanAt === null
    ? "Not scanned yet."
    : `Last scanned ${timeAgo(health.lastScanAt, now)}.`;
}

/** What is wrong with an organisation's scanning, one sentence each; none when nothing is. */
export function orgNotices(health: OrgHealth): string[] {
  if (health.installError === "suspended") return ["The GitHub App installation is suspended."];
  if (health.installError === "no-access") {
    return ["GitHub refused FlakeSlash access to this installation. Check the App's permissions."];
  }
  if (health.installError !== null) {
    return ["FlakeSlash could not get a token for this installation; it may have been removed."];
  }
  const notices: string[] = [];
  if (health.actionsRepos.length > 0) {
    notices.push(
      `FlakeSlash cannot read Actions in ${reposText(health.actionsRepos)}. Give the App Actions read access.`,
    );
  }
  if (health.failedRepos.length > 0) {
    const more = health.failedRepos.length > 1 ? "," : "";
    notices.push(`Scanning ${reposText(health.failedRepos)}${more} failed on its last try.`);
  }
  return notices;
}

/** What is wrong with the scan as a whole, or null: it has stopped running, or its last batch could not run. */
export function batchNotice(batch: BatchHealth | null, now: string): string | null {
  if (batch === null) return null;
  if (Date.parse(now) - Date.parse(batch.at) > STALE_AFTER_MS) {
    return `Scanning has not run since ${utcTime(batch.at)}.`;
  }
  return batch.error === null ? null : "The last scan could not run.";
}
