/** Typed readers for what `flakeslash ... --json` prints, so a test asserts on real types, not `any`. */
import type { ExplainResult, IssueSummary, RepoScan } from "@hackcove/flakeslash-engine";
import type { catalogueJson } from "../src/catalogue-output.ts";

export interface ScanJson {
  repos: RepoScan[];
  explanations: ExplainResult | null;
  /** Absent when the scan stopped on an error before ranking. */
  catalogue?: ReturnType<typeof catalogueJson>;
}

export interface IssueJson {
  issues: IssueSummary[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isScanJson = (value: unknown): value is ScanJson =>
  isRecord(value) &&
  Array.isArray(value.repos) &&
  "explanations" in value &&
  (value.catalogue === undefined || Array.isArray(value.catalogue));

const isIssueJson = (value: unknown): value is IssueJson =>
  isRecord(value) && Array.isArray(value.issues);

/** The `scan --json` output; throws when it is not that shape. */
export function scanJson(out: string): ScanJson {
  const parsed: unknown = JSON.parse(out);
  if (!isScanJson(parsed)) throw new Error(`not scan --json output: ${out}`);
  return parsed;
}

/** The first repo of the `scan --json` output; throws when there is none. */
export function firstRepo(out: string): RepoScan {
  const [repo] = scanJson(out).repos;
  if (repo === undefined) throw new Error(`scan --json output lists no repo: ${out}`);
  return repo;
}

/** The `issue list --json` output; throws when it is not that shape. */
export function issueJson(out: string): IssueJson {
  const parsed: unknown = JSON.parse(out);
  if (!isIssueJson(parsed)) throw new Error(`not issue list --json output: ${out}`);
  return parsed;
}
