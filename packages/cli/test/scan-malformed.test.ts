import { Database } from "bun:sqlite";
import { describe, expect, it } from "vitest";
import {
  REPO,
  fakeGitHub,
  job,
  jobsOf,
  jobsPath,
  json,
  pullsPath,
  run,
  runsOf,
  runsPath,
  shaOf,
} from "../../engine/test/github-fake.ts";
import { SINCE, useScan } from "./scan-harness.ts";

/** One run with one passing job, 21. */
const routes = () =>
  fakeGitHub({
    [runsPath()]: runsOf(run(2, "2026-11-03T00:00:00Z")),
    [pullsPath(shaOf(2))]: json([]),
    [jobsPath(2, 1)]: jobsOf(job(21, 2)),
  });

describe("flakeslash scan: a malformed stored row", () => {
  const scan = useScan();

  /** Sets `sql` on the store file, as a writer the engine does not know might. */
  function corrupt(sql: string) {
    const db = new Database(scan.storePath());
    try {
      db.run(sql);
    } finally {
      db.close();
    }
  }

  it("exits 1 naming the job whose steps are malformed", async () => {
    expect((await scan.exec(["scan", REPO, "--since", SINCE], routes())).code).toBe(0);
    corrupt("UPDATE jobs SET steps = '{}' WHERE job_id = 21");

    const result = await scan.exec(["scan", REPO, "--since", SINCE], routes());
    expect(result.code).toBe(1);
    expect(result.err).toContain(
      `the store holds job steps that are not a list (repo ${REPO}, run 2 attempt 1, job 21)`,
    );
  });

  it("exits 1 naming the issue whose signatures are malformed", async () => {
    expect((await scan.exec(["scan", REPO, "--since", SINCE], routes())).code).toBe(0);
    corrupt(
      "INSERT INTO issues (id, name, kind, status, signatures, explanation, edited) VALUES ('key:bad', 'bad', 'other', 'potential', 'not json', NULL, 0)",
    );

    const result = await scan.exec(["scan", REPO, "--since", SINCE], routes());
    expect(result.code).toBe(1);
    expect(result.err).toContain(
      "the store holds issue signatures that are not JSON (issue key:bad)",
    );
  });
});
