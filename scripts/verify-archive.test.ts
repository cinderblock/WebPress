import { describe, expect, test } from "bun:test";
import { findArchiveGaps, type ManifestRecord } from "./verify-archive";

const record = (path: string, originalBytes: number): ManifestRecord => ({
  path,
  originalBytes,
  bytes: 1000,
});

describe("findArchiveGaps", () => {
  test("passes when every original is present at the right size", () => {
    const records = [record("public/media/2025/07/a.jpg", 5000)];
    const archived = new Map([["2025/07/a.jpg", 5000]]);
    expect(findArchiveGaps(records, archived)).toEqual([]);
  });

  test("reports an original that was never archived", () => {
    const records = [record("public/media/2025/07/a.jpg", 5000)];
    const gaps = findArchiveGaps(records, new Map());
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.reason).toBe("missing");
    expect(gaps[0]!.path).toBe("2025/07/a.jpg");
  });

  test("reports a truncated archive copy", () => {
    // The interrupted-transfer case: the file exists, so a naive existence
    // check would call it archived.
    const records = [record("public/media/a.jpg", 5000)];
    const gaps = findArchiveGaps(records, new Map([["a.jpg", 1234]]));
    expect(gaps[0]!.reason).toBe("size-mismatch");
    expect(gaps[0]!.detail).toContain("1234");
  });

  test("checks every record, not just the first", () => {
    const records = [
      record("public/media/a.jpg", 1),
      record("public/media/b.jpg", 2),
      record("public/media/c.jpg", 3),
    ];
    const archived = new Map([["b.jpg", 2]]);
    expect(findArchiveGaps(records, archived).map((g) => g.path)).toEqual([
      "a.jpg",
      "c.jpg",
    ]);
  });
});
