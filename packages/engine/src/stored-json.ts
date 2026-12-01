/**
 * Readers for the JSON text a store (the CLI's SQLite, the web app's D1) keeps in a column, each checking the shape it returns, so a
 * row the engine did not write fails loudly instead of reaching the engine as the wrong type. A failure is a `StoredRowError`
 * naming the row and the column, so a reader that can do without the row catches exactly that and nothing else.
 */
import type { Explanation, IssueSignature } from "./catalogue.ts";
import type { JobRecord } from "./providers/github-actions.ts";
import { KINDS } from "./starter-signatures.ts";

type JobStep = JobRecord["steps"][number];
type JobAnnotation = JobRecord["annotations"][number];

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null;

const isText = (value: unknown): value is string => typeof value === "string";

const isStep = (value: unknown): value is JobStep =>
  isFields(value) && isText(value.name) && (value.conclusion === null || isText(value.conclusion));

const isAnnotation = (value: unknown): value is JobAnnotation =>
  isFields(value) && isText(value.title) && isText(value.message);

const isPattern = (value: unknown): boolean =>
  Array.isArray(value) && value.length >= 1 && value.length <= 2 && value.every(isText);

const isSignature = (value: unknown): value is IssueSignature =>
  isFields(value) &&
  ((value.type === "key" && isText(value.key)) ||
    (value.type === "pattern" && isPattern(value.all)));

const isExplanation = (value: unknown): value is Explanation =>
  isFields(value) &&
  [value.component, value.cause, value.evidence, value.repo, value.model].every(isText) &&
  typeof value.jobId === "number" &&
  KINDS.some((kind) => kind === value.kind);

/** A stored row whose JSON column is not what the engine writes: which table, which row, which column. */
export class StoredRowError extends Error {
  constructor(
    readonly table: "jobs" | "issues",
    /** The row, as a person finds it: `repo o/r, run 12 attempt 1, job 34` or `issue key:a`. */
    readonly key: string,
    readonly column: string,
    problem: string,
  ) {
    super(`${problem} (${key})`);
    this.name = "StoredRowError";
  }
}

/** `text` parsed, or an error saying the store holds `notJson`. */
function jsonOf(text: string, notJson: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`the store holds ${notJson}`);
  }
}

function listOf<T>(text: string, isItem: (value: unknown) => value is T, what: string): T[] {
  const parsed = jsonOf(text, `${what} that are not JSON`);
  if (!Array.isArray(parsed)) throw new Error(`the store holds ${what} that are not a list`);
  return parsed.map((item: unknown) => {
    if (!isItem(item)) throw new Error(`the store holds malformed ${what}`);
    return item;
  });
}

const stepsOf = (text: string): JobStep[] => listOf(text, isStep, "job steps");

const annotationsOf = (text: string): JobAnnotation[] =>
  listOf(text, isAnnotation, "job annotations");

const signaturesOf = (text: string): IssueSignature[] =>
  listOf(text, isSignature, "issue signatures");

function explanationOf(text: string): Explanation {
  const parsed = jsonOf(text, "an explanation that is not JSON");
  if (!isExplanation(parsed)) throw new Error("the store holds a malformed explanation");
  return parsed;
}

/** Reads one column of a row, any failure to read it a `StoredRowError` naming the row. */
function readColumn<T>(
  table: StoredRowError["table"],
  key: string,
  name: string,
  read: () => T,
): T {
  try {
    return read();
  } catch (error) {
    throw new StoredRowError(
      table,
      key,
      name,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** A job row's key, as `StoredRowError` names it. */
const jobRowKey = (row: { repo: string; runId: number; runAttempt: number; jobId: number }) =>
  `repo ${row.repo}, run ${row.runId} attempt ${row.runAttempt}, job ${row.jobId}`;

/** A stored job row's steps and annotations. */
export function jobJsonOf(row: {
  repo: string;
  runId: number;
  runAttempt: number;
  jobId: number;
  steps: string;
  annotations: string;
}): Pick<JobRecord, "steps" | "annotations"> {
  const key = jobRowKey(row);
  return {
    steps: readColumn("jobs", key, "steps", () => stepsOf(row.steps)),
    annotations: readColumn("jobs", key, "annotations", () => annotationsOf(row.annotations)),
  };
}

/** A stored issue row's signatures and explanation (none when the column is NULL). */
export function issueJsonOf(row: { id: string; signatures: string; explanation: string | null }): {
  signatures: IssueSignature[];
  explanation: Explanation | null;
} {
  const key = `issue ${row.id}`;
  const { explanation } = row;
  return {
    signatures: readColumn("issues", key, "signatures", () => signaturesOf(row.signatures)),
    explanation:
      explanation === null
        ? null
        : readColumn("issues", key, "explanation", () => explanationOf(explanation)),
  };
}
