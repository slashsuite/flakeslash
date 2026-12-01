import { describe, expect, test } from "vitest";
import { StoredRowError } from "@hackcove/flakeslash-engine";
import { mapSkipping } from "./rows.ts";

describe("mapSkipping", () => {
  test("leaves out a row whose map throws a StoredRowError and hands that error to skipped", () => {
    const bad = new StoredRowError(
      "jobs",
      "job 2",
      "steps",
      "the store holds steps that are not JSON",
    );
    const skipped: StoredRowError[] = [];
    const mapped = mapSkipping(
      [1, 2, 3],
      (n) => {
        if (n === 2) throw bad;
        return n * 10;
      },
      skipped,
    );
    expect(mapped).toEqual([10, 30]);
    expect(skipped).toEqual([bad]);
  });

  test("throws any other error the map throws and skips nothing", () => {
    const boom = new Error("boom");
    const skipped: StoredRowError[] = [];
    expect(() =>
      mapSkipping(
        [1, 2],
        (n) => {
          if (n === 2) throw boom;
          return n;
        },
        skipped,
      ),
    ).toThrow(boom);
    expect(skipped).toEqual([]);
  });
});
