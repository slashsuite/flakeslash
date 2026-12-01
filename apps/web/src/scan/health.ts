/**
 * Scan health: what the scan stores when it cannot do its work, so the dashboard can say so instead of
 * going quietly stale. Each failure is logged as well. The home page reads it through
 * `src/server/access.ts` and words it in `src/lib/scan-health.ts`.
 *
 * - A repo whose turn threw keeps why in `repos.last_error`; the next turn clears it as it starts.
 * - An installation the batch skipped keeps why in `organisations.install_error`; discovery clears it
 *   when it records the installation again.
 * - The batch itself keeps when it last ran and whether it could run in `app_meta`'s `scan_batch` row.
 */
import { GitHubApiError } from "@hackcove/flakeslash-engine";
import { and, eq } from "drizzle-orm";
import type { Db } from "#/db/db.ts";
import { appMeta, organisations, repos } from "#/db/schema.ts";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A repo's `last_error` when GitHub refused its Actions runs: the App lacks Actions read there. */
export const NO_ACTIONS_READ = "no-actions-read";
/** The prefix of any other repo's `last_error`, followed by the start of the error. */
const FAILED = "failed";
/** How much of the error a `failed` repo keeps. */
const ERROR_CHARS = 200;

/**
 * `suspended`: the account suspended the App. `no-token`: GitHub answered 401 or 404 for its token or
 * repo list. `no-access`: GitHub answered a 403 that was not a rate limit (a missing permission).
 */
export type InstallError = "suspended" | "no-token" | "no-access";

/** `no-installations-list`: GitHub would not list the App's installations. `failed`: the batch threw. */
type BatchError = "no-installations-list" | "failed";

/** The `app_meta` key of the batch's state. Its value is a `ScanBatch` as JSON. */
export const SCAN_BATCH_KEY = "scan_batch";

export interface ScanBatch {
  /** ISO 8601: when the batch ran. */
  at: string;
  error: BatchError | null;
}

/**
 * What a repo's failed turn stores. A 403 that reaches the scan is a refusal (the engine cuts the read on a
 * rate limit's 403 instead of throwing), and the only 404 it throws is the runs listing it cannot see: both are the App
 * missing Actions read on the repo.
 */
export function repoErrorOf(error: unknown): string {
  if (error instanceof GitHubApiError && (error.httpStatus === 403 || error.httpStatus === 404))
    return NO_ACTIONS_READ;
  return `${FAILED}: ${message(error).slice(0, ERROR_CHARS)}`;
}

/** Records why a repo's turn failed. */
export function markRepo(
  db: Db,
  turn: { orgId: number; name: string },
  error: unknown,
  at: string,
) {
  return db
    .update(repos)
    .set({ lastError: repoErrorOf(error), lastErrorAt: at })
    .where(and(eq(repos.orgId, turn.orgId), eq(repos.name, turn.name)));
}

/** Records why the batch skipped an installation. A row that is not held yet is left alone. */
export function markInstallation(db: Db, orgId: number, error: InstallError, at: string) {
  return db
    .update(organisations)
    .set({ installError: error, installErrorAt: at })
    .where(eq(organisations.id, orgId));
}

/** Records that a batch ran, and whether it could. */
export function recordBatch(db: Db, batch: ScanBatch) {
  const value = JSON.stringify(batch);
  return db
    .insert(appMeta)
    .values({ key: SCAN_BATCH_KEY, value })
    .onConflictDoUpdate({ target: appMeta.key, set: { value } });
}

/** The batch's state from its `app_meta` value, or null when there is none or it does not parse. */
export function parseBatch(value: string | undefined): ScanBatch | null {
  if (value === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const at: unknown = Reflect.get(parsed, "at");
  const error: unknown = Reflect.get(parsed, "error");
  if (typeof at !== "string") return null;
  if (error === "no-installations-list" || error === "failed") return { at, error };
  return { at, error: null };
}
