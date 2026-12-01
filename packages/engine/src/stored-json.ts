/**
 * Readers for the JSON text a store (the CLI's SQLite, the web app's D1) keeps in a column, each checking the shape it returns, so a
 * row the engine did not write fails loudly instead of reaching the engine as the wrong type.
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

function listOf<T>(text: string, isItem: (value: unknown) => value is T, what: string): T[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error(`the store holds ${what} that are not a list`);
  return parsed.map((item: unknown) => {
    if (!isItem(item)) throw new Error(`the store holds malformed ${what}`);
    return item;
  });
}

export const stepsOf = (text: string): JobStep[] => listOf(text, isStep, "job steps");

export const annotationsOf = (text: string): JobAnnotation[] =>
  listOf(text, isAnnotation, "job annotations");

export const signaturesOf = (text: string): IssueSignature[] =>
  listOf(text, isSignature, "issue signatures");

export function explanationOf(text: string): Explanation {
  const parsed: unknown = JSON.parse(text);
  if (!isExplanation(parsed)) throw new Error("the store holds a malformed explanation");
  return parsed;
}
