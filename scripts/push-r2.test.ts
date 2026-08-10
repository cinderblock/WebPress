import { describe, expect, test } from "bun:test";
import { archiveKey, parsePushArgs } from "./push-r2";

describe("parsePushArgs", () => {
  test("requires nothing but reads every option", () => {
    const a = parsePushArgs([
      "--bucket",
      "b",
      "--account",
      "acc",
      "--prefix",
      "orig/",
      "--concurrency",
      "8",
      "--dry-run",
    ]);
    expect(a.bucket).toBe("b");
    expect(a.account).toBe("acc");
    expect(a.prefix).toBe("orig/");
    expect(a.concurrency).toBe(8);
    expect(a.dryRun).toBe(true);
  });

  test("defaults the prefix so derivatives can share the bucket later", () => {
    expect(parsePushArgs(["--bucket", "b"]).prefix).toBe("originals/");
  });

  test("defaults concurrency and dry-run off", () => {
    const a = parsePushArgs(["--bucket", "b"]);
    expect(a.concurrency).toBe(4);
    expect(a.dryRun).toBe(false);
  });
});

describe("archiveKey", () => {
  test("maps a manifest path to its archive-relative key", () => {
    expect(archiveKey("public/media/2025/07/flyer.jpg")).toBe(
      "2025/07/flyer.jpg",
    );
  });

  test("leaves an already-relative path alone", () => {
    expect(archiveKey("2025/07/flyer.jpg")).toBe("2025/07/flyer.jpg");
  });
});
