/**
 * Rows to engine types: how the store and the pages read a catalogue row, in one place, so both map
 * a row the same way. Each mapper throws on a value the engine does not know.
 */
import {
  KINDS,
  isRunner,
  issueJsonOf,
  jobJsonOf,
  StoredRowError,
  type CompareResult,
  type Failure,
  type Issue,
  type JobExcerpt,
  type JobRecord,
  type ModelCall,
} from "@hackcove/flakeslash-engine";
import type { compares, failures, issues, jobs } from "./schema.ts";

export function statusOf(value: string): JobExcerpt["status"] {
  if (value !== "kept" && value !== "gone") {
    throw new Error(`the store holds an unknown excerpt status: ${value}`);
  }
  return value;
}

function providerOf(value: string): JobRecord["provider"] {
  if (value !== "github-actions") throw new Error(`the store holds an unknown provider: ${value}`);
  return value;
}

export function outcomeOf(value: string): ModelCall["outcome"] {
  if (value !== "explained" && value !== "invalid") {
    throw new Error(`the store holds an unknown model call outcome: ${value}`);
  }
  return value;
}

export function jobFromRow(row: typeof jobs.$inferSelect): JobRecord {
  if (!isRunner(row.runner)) throw new Error(`the store holds an unknown runner: ${row.runner}`);
  return {
    repo: row.repo,
    workflow: row.workflow,
    jobName: row.jobName,
    jobId: row.jobId,
    url: row.url,
    commit: row.commitSha,
    branch: row.branch,
    prNumber: row.prNumber,
    provider: providerOf(row.provider),
    runner: row.runner,
    runnerName: row.runnerName,
    runId: row.runId,
    runAttempt: row.runAttempt,
    conclusion: row.conclusion,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    ...jobJsonOf(row),
  };
}

export function issueFromRow(row: typeof issues.$inferSelect): Issue {
  const kind = KINDS.find((known) => known === row.kind);
  if (kind === undefined) throw new Error(`the store holds an unknown issue kind: ${row.kind}`);
  if (row.status !== "potential" && row.status !== "confirmed" && row.status !== "dismissed") {
    throw new Error(`the store holds an unknown issue status: ${row.status}`);
  }
  return {
    id: row.id,
    name: row.name,
    kind,
    status: row.status,
    ...issueJsonOf(row),
    edited: row.edited,
  };
}

export function failureFromRow(row: typeof failures.$inferSelect): Failure {
  return {
    repo: row.repo,
    jobId: row.jobId,
    url: row.url,
    signature: row.signature,
    issueId: row.issueId,
    file: row.file,
    title: row.title,
    location: row.location,
    errorLine: row.errorLine,
  };
}

function isNames(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((name) => typeof name === "string");
}

/** A NULL list is a commit GitHub no longer has. */
export function compareFromRow(row: Pick<typeof compares.$inferSelect, "files">): CompareResult {
  if (row.files === null) return { status: "missing" };
  const parsed: unknown = JSON.parse(row.files);
  if (!isNames(parsed)) throw new Error("the store holds a compare that is not a list of files");
  return { status: "ok", files: parsed };
}

/**
 * Maps `rows` with `map`, leaving out each row whose JSON column is malformed and handing its
 * `StoredRowError` to `skipped`. Any other error still throws.
 */
export function mapSkipping<R, T>(rows: R[], map: (row: R) => T, skipped: StoredRowError[]): T[] {
  return rows.flatMap((row) => {
    try {
      return [map(row)];
    } catch (error) {
      if (!(error instanceof StoredRowError)) throw error;
      skipped.push(error);
      return [];
    }
  });
}

/** One log line for the rows a read left out: each row's table, key and column. */
export function skippedLine(what: string, skipped: StoredRowError[]): string {
  const rows = skipped.map((e) => `${e.table} (${e.key}) ${e.column}`).join("; ");
  return `${what} skipped ${skipped.length} malformed stored rows: ${rows}`;
}
