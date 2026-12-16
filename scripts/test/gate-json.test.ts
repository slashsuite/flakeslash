import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "../..");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown) {
  if (!isRecord(value)) throw new Error("Expected mapping");
  return value;
}

function workflow(name: string) {
  return record(Bun.YAML.parse(readFileSync(join(root, ".github/workflows", name), "utf8")));
}

const ci = workflow("ci.yml");
const audit = workflow("audit.yml");
const gate = record(record(ci.jobs).gate);
const report = record(record(audit.jobs).audit);
const local = record(JSON.parse(readFileSync(join(root, "gate.json"), "utf8")));

function allowsFailure(entry: Record<string, unknown>) {
  const value = entry["continue-on-error"] ?? false;
  if (typeof value !== "boolean") throw new Error("Expected boolean continue-on-error");
  return value;
}

function commands(job: Record<string, unknown>) {
  if (!Array.isArray(job.steps)) throw new Error("Missing steps");
  return job.steps
    .map(record)
    .filter((step) => !step.uses)
    .map((step) => {
      if (typeof step.run !== "string") throw new Error("Missing command");
      expect(step["working-directory"]).toBeUndefined();
      expect(step.if).toBeUndefined();
      return { run: step.run.trim(), allowed: allowsFailure(step) };
    });
}

// Stub command exits without running the shell or contacting the registry.
function exitCode(job: Record<string, unknown>, exits: Record<string, number>) {
  for (const step of commands(job)) {
    const code = exits[step.run] ?? 0;
    if (code && !step.allowed && !allowsFailure(job)) return code;
  }
  return 0;
}

test("gate.json runs what CI's gate job runs, in the same order", () => {
  expect(commands(local)).toEqual(commands(gate));
});

test("an advisory cannot block either gate, but a test failure blocks both", () => {
  for (const job of [gate, local]) {
    expect(commands(job).map((step) => step.run)).not.toContain("bun run audit");
    expect(exitCode(job, { "bun run test": 2 })).toBe(2);
  }
});

test("continue-on-error applies only to the allowed failure", () => {
  const advisory = { run: "bun run audit", "continue-on-error": true };
  const job = { steps: [advisory, { run: "bun run test" }] };
  expect(exitCode(job, { "bun run audit": 1 })).toBe(0);
  expect(exitCode(job, { "bun run audit": 1, "bun run test": 2 })).toBe(2);
  expect(exitCode({ ...job, "continue-on-error": true }, { "bun run test": 2 })).toBe(0);
});

test("daily and manual audits on main surface failures", () => {
  expect(audit.on).toEqual({ schedule: [{ cron: "37 5 * * *" }], workflow_dispatch: null });
  expect(audit.permissions).toEqual({ contents: "read" });
  expect(report.if).toBe("github.ref == 'refs/heads/main'");
  expect(commands(report).map((step) => step.run)).toEqual([
    "bun install --frozen-lockfile",
    "bun run audit",
  ]);
  expect(exitCode(report, { "bun run audit": 1 })).toBe(1);
});
