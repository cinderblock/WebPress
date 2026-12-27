import { describe, expect, test } from "bun:test";
import { ago, nowIn, todayIn } from "./dates";
import { buildFrontmatter, classify } from "./frontmatter";
import { buildGroups } from "./groups";
import { canEdit, toDraft, toRRule, weekdayOfDate } from "./recurrence-model";

describe("repeat rules", () => {
  test.each([
    "FREQ=WEEKLY;BYDAY=TU",
    "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE",
    "FREQ=MONTHLY;BYDAY=3SA",
    "FREQ=MONTHLY;BYDAY=2TH,4TH",
    "FREQ=MONTHLY;INTERVAL=2;BYDAY=-1FR;UNTIL=20271231",
    "FREQ=WEEKLY;BYDAY=TU;COUNT=10",
  ])("%s survives being opened and saved", (rrule) => {
    expect(canEdit(rrule)).toBe(true);
    expect(toRRule(toDraft(rrule, "MO"))).toBe(rrule);
  });

  test("a rule the controls would lose part of isn't offered", () => {
    expect(canEdit("FREQ=MONTHLY;BYDAY=1MO,3TU")).toBe(false);
    expect(canEdit("FREQ=HOURLY")).toBe(false);
  });

  test("a weekly rule with no day means the event's own", () => {
    expect(canEdit("FREQ=WEEKLY")).toBe(true);
    expect(toDraft("FREQ=WEEKLY", "TH").days).toEqual(["TH"]);
    expect(weekdayOfDate("2026-08-15")).toBe("SA");
  });
});

describe("the list of files", () => {
  const nav = [
    { label: "About", to: "/about/" },
    {
      label: "Groups",
      children: [
        { label: "Hiking", to: "/hiking" },
        { label: "More", children: [{ label: "Chess", to: "/chess" }] },
        { label: "About again", to: "/about" },
        { label: "Elsewhere", to: "https://x.example" },
      ],
    },
  ];
  const summary = (items: string[]) =>
    buildGroups(items, nav).map((g) => [g.label, g.items, g.open]);

  test("follows the menu, with each page once", () => {
    const page = (name: string) => `content/pages/${name}.md`;
    expect(
      summary([page("chess"), page("hiking"), page("old"), page("about")]),
    ).toEqual([
      ["Main pages", [page("about")], true],
      ["Groups", [page("hiking"), page("chess")], true],
      ["Other pages", [page("old")], false],
    ]);
  });

  test("puts the newest year first, and opens only that one", () => {
    const old = "content/events/2025/2025-01-01-a.md";
    const may = "content/events/2026/2026-05-01-b.md";
    const june = "content/events/2026/2026-06-01-c.md";
    const series = "content/events/potluck.md";
    const config = "content/config/site.json";
    expect(summary([old, may, june, series, config])).toEqual([
      ["Repeating events", [series], true],
      ["Events, 2026", [june, may], true],
      ["Events, 2025", [old], false],
      ["Site settings", [config], false],
    ]);
  });
});

describe("details", () => {
  const original = {
    id: "7",
    title: "Potluck",
    date: "2026-01-21T18:30:00",
    start: "2026-08-15 14:00",
    tags: ["a", "b"],
    order: 2,
    draft: false,
    venue: { name: "Hall" },
  };
  const change = (values: Parameters<typeof buildFrontmatter>[2]) =>
    buildFrontmatter(original, classify(original), values, "UTC");

  test("each gets a control that suits it", () => {
    const kinds = classify(original).map((s) => [s.key, s.kind, s.advanced]);
    expect(kinds).toEqual([
      ["date", "datetime", false],
      ["start", "datetime", false],
      ["tags", "list", false],
      ["order", "number", false],
      ["draft", "switch", false],
      ["venue", "place", false],
      ["recurrence", "recurrence", false],
      ["id", "readonly", true],
    ]);
  });

  test("untouched ones are saved exactly as they were", () => {
    expect(change({})).toEqual(original);
    expect(change({ draft: true })).toEqual({ ...original, draft: true });
  });

  test("changed ones keep the file's way of writing them", () => {
    expect(
      change({
        date: "2026-02-01T09:00",
        start: "2026-08-16T15:00",
        tags: " a, c ,,",
        order: "3",
      }),
    ).toMatchObject({
      date: "2026-02-01T09:00:00",
      start: "2026-08-16 15:00",
      tags: ["a", "c"],
      order: 3,
    });
    expect(change({ order: "" }).order).toBe(2);
    expect(change({ order: "-" }).order).toBe(2);
  });

  test("a place is a name, unless the file says more about it", () => {
    expect(change({ venue: "Park" }).venue).toEqual({ name: "Park" });
    expect(change({ venue: " " })).not.toHaveProperty("venue");
    const full = { venue: { name: "Hall", city: "Paris" } };
    expect(classify(full)[0].kind).toBe("readonly");
  });

  test("an event that stops repeating has no rule at all", () => {
    const repeating = { ...original, recurrence: { rrule: "FREQ=WEEKLY" } };
    const specs = classify(repeating);
    expect(
      buildFrontmatter(repeating, specs, { recurrence: null }, "UTC"),
    ).toEqual(original);
  });

  test("a page that says when it changed is kept up to date", () => {
    const old = { modified: "2020-01-01T00:00:00" };
    const saved = buildFrontmatter(old, classify(old), {}, "UTC");
    expect(String(saved.modified) > "2026").toBe(true);
  });
});

test("dates are the site's, wherever the reader is", () => {
  const now = new Date("2026-12-20T04:05:06Z");
  expect(nowIn("America/Los_Angeles", now)).toBe("2026-12-19T20:05:06");
  expect(todayIn("Asia/Tokyo", now)).toBe("2026-12-20");
  expect(nowIn("UTC", new Date("2026-12-20T00:00:00Z"))).toBe(
    "2026-12-20T00:00:00",
  );
});

test("says how long ago in the largest unit that fits", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  expect(ago("2026-12-20T11:57:00Z", now)).toBe("3 minutes ago");
  expect(ago("2026-12-19T12:00:00Z", now)).toBe("yesterday");
  expect(ago("2024-12-19T12:00:00Z", now)).toBe("2 years ago");
});
