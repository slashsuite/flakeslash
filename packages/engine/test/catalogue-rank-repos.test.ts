import { expect, it } from "vitest";
import { rankIssues, type Failure, type Issue, type JobRecord } from "../src/index.ts";

const ISSUE: Issue = {
  id: "key:boom",
  name: "boom",
  kind: "other",
  status: "potential",
  signatures: [],
  explanation: null,
  edited: false,
};

/** A failed job of `repo`, on its own page and commit. */
function failedJob(repo: string, jobId: number, startedAt = "2026-11-20T10:00:00Z"): JobRecord {
  return {
    repo,
    workflow: "CI",
    jobName: "test",
    jobId,
    url: `https://github.com/${repo}/actions/runs/1/job/${jobId}`,
    commit: `commit-${jobId}`,
    branch: "main",
    prNumber: null,
    provider: "github-actions",
    runner: "github-hosted",
    runnerName: "GitHub Actions 1",
    runId: 1,
    runAttempt: 1,
    conclusion: "failure",
    startedAt,
    completedAt: startedAt,
    steps: [],
    annotations: [],
  };
}

function failureOf({ repo, jobId, url }: JobRecord): Failure {
  return {
    repo,
    jobId,
    url,
    signature: "sig:boom",
    issueId: ISSUE.id,
    file: null,
    title: null,
    location: null,
    errorLine: "boom",
  };
}

it("lists the repos of an issue's counted failures: lowercase, sorted, once each", () => {
  const records = [
    failedJob("acme/web", 1),
    failedJob("acme/app", 2),
    failedJob("Acme/Web", 3),
    failedJob("acme/old", 4, "2026-10-30T10:00:00Z"),
  ];
  const [entry] = rankIssues({
    records,
    failures: records.map(failureOf),
    issues: [ISSUE],
    flakes: [],
    suspects: [],
    now: "2026-12-01T00:00:00Z",
  });

  expect(entry?.repos).toEqual(["acme/app", "acme/web"]);
});
