---
id: 1003
slug: content-model
path: /docs/content-model
title: Content Model
modified: '2026-07-24T12:00:00'
order: 2
---

All content is committed Markdown: **one file per item**, with YAML frontmatter, under `content/`:

```
content/
  pages/<url-path>.md               mirrors the page URL path
  posts/<year>/<date>-<slug>.md     blog posts, bucketed by year
  events/<slug>.md                  recurring series (one file each)
  events/<year>/<key>.md            one-off events, bucketed by year
  config/*.json                     site settings, navigation, style rules
```

New content is a new file, so two people adding content never touch the same file and merges stay trivial.

## Frontmatter by type

**Pages** need `id`, `slug`, `path`, and `title`; optional `modified`, `parent`, `order`, and `featuredImage`. The `path` is the page's URL, without a trailing slash, e.g. `/about` (a WordPress-style `/about/` is accepted and served as `/about`).

**Posts** need `id`, `slug`, `path`, `title`, and `date`; optional `modified`, `excerpt` (auto-derived from the body if omitted), `categories`, `tags`, and `featuredImage`.

**Events** need `id`, `path`, `title`, `start`, and `end` (local wall-clock times, `YYYY-MM-DD HH:MM:SS`); optional `allDay`, `timezone` (defaults to the site timezone from `content/config/site.json`), `venue`, `organizer`, `isVirtual`, `virtualUrl`, `cost`, `website`, `categories`, and `image`.

Content migrated from WordPress keeps its original numeric `id` and URL `path`, so old links keep working. For content you author directly, any unique id works — pick the next free number.

## Drafts

Add `draft: true` to a page, post, or event to keep it out of the published site. It gets no address, and no list mentions it. Remove the line, or set it to `false`, to publish.

## Recurring events

A recurring series is **one file**, not hundreds of pre-generated instances. Add a `recurrence:` block with an iCalendar rule:

```yaml
recurrence:
  rrule: FREQ=MONTHLY;BYDAY=3SA   # the third Saturday of every month
  exdate: ['2026-12-19']          # optional: dates that don't happen
  rdate: ['2026-12-12']           # optional: extra dates, e.g. where one moved to
```

Rules can be weekly (`FREQ=WEEKLY;BYDAY=TU,TH`, or `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO` for every other Monday) or monthly by weekday (`FREQ=MONTHLY;BYDAY=2TH,4TH`, or `-1SU` for the last Sunday). Add `UNTIL=20270101` to end the series. A rule of any other kind stops the build.

The `start` date is the series anchor (its time of day carries to every instance). At build time the series expands into dated instances over a rolling 180-day window; the scheduled daily rebuild keeps the window moving. Each instance gets the series path plus its date, e.g. `/event/community-call/2026-07-29`, and the series path itself shows the next date.

## Generated artifacts

The app never reads Markdown at runtime. `bun run build:content` assembles everything under `content/` into JSON files in `content/generated/` (plus `public/sitemap.xml` and `public/robots.txt`). Those files are **git-ignored build artifacts** — never hand-edit or commit them; they are rebuilt on every dev/build run from the Markdown source of truth.

## Style rules

`content/config/style-rules.json` holds regex-based prose rules the linter (`bun run lint:content`) and the in-browser editor both enforce — for example, the starter rules flag misspellings of the WebPress brand name (like `Webpress`) as errors and discourage non-inclusive phrasing as warnings. Rules are data, not code: adding one is a content edit, no deploy needed. Inline code, code fences, URLs, and link targets are masked before matching, so rules only ever fire on prose.
