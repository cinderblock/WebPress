import { describe, expect, test } from "bun:test";
import { expandSeries } from "./series";

const SERIES = {
  id: 7,
  path: "/event/potluck",
  title: "Potluck",
  start: "2026-08-15 14:00:00",
  end: "2026-08-15 18:00:00",
  recurrence: { rrule: "FREQ=MONTHLY;BYDAY=3SA", exdate: ["2026-09-19"] },
};

describe("expandSeries", () => {
  test("makes one event per date, at the series' time of day", () => {
    const got = expandSeries(SERIES, "2026-08-01", "2026-10-31");
    expect(got.map((e) => [e.id, e.path, e.start, e.end])).toEqual([
      [
        "7-2026-08-15",
        "/event/potluck/2026-08-15",
        "2026-08-15 14:00:00",
        "2026-08-15 18:00:00",
      ],
      [
        "7-2026-10-17",
        "/event/potluck/2026-10-17",
        "2026-10-17 14:00:00",
        "2026-10-17 18:00:00",
      ],
    ]);
    expect(got.every((e) => e.series === "/event/potluck")).toBe(true);
    expect(got.every((e) => !("recurrence" in e))).toBe(true);
  });

  test("an event that runs past midnight ends the next day, each time", () => {
    const late = { ...SERIES, end: "2026-08-16 01:00:00" };
    const got = expandSeries(late, "2026-08-01", "2026-10-31");
    expect(got.map((e) => [e.start, e.end])).toEqual([
      ["2026-08-15 14:00:00", "2026-08-16 01:00:00"],
      ["2026-10-17 14:00:00", "2026-10-18 01:00:00"],
    ]);
  });

  test("leaves a one-off event as it is", () => {
    const { recurrence: _, ...oneOff } = SERIES;
    expect(expandSeries(oneOff, "2026-08-01", "2026-10-31")).toEqual([oneOff]);
  });

  test("fails on a series with no start, rather than publishing nothing", () => {
    expect(() =>
      expandSeries({ ...SERIES, start: "" }, "2026-08-01", "2026-10-31"),
    ).toThrow("/event/potluck repeats, so it needs a start");
  });
});
