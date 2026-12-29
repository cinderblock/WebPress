/**
 * The fields above a page's text, from its frontmatter: a switch for a yes or
 * no, a date picker for a date, and so on.
 *
 * Only fields that someone changes are rewritten. The rest are saved exactly as
 * they were, so a small edit is a small change in the history.
 */

import { useState } from "react";
import type { Recurrence } from "webpress/plugins/events/recurrence";
import { Switch } from "./controls";
import { nowIn } from "./dates";
import { RecurrenceField } from "./recurrence-field";

type FieldKind =
  | "readonly"
  | "switch"
  | "datetime"
  | "list"
  | "text"
  | "number"
  | "place"
  | "recurrence";

export type FieldValue = string | boolean | Recurrence | null;

export interface FieldSpec {
  key: string;
  kind: FieldKind;
  /** Shown only when asked for. */
  advanced: boolean;
  /** The value, as its control holds it. */
  initial: FieldValue;
}

const LABELS: Record<string, string> = {
  allDay: "All day",
  categories: "Categories",
  cost: "Cost",
  date: "Date",
  draft: "Keep off the site",
  end: "Ends",
  excerpt: "Summary",
  id: "ID",
  isVirtual: "Online",
  modified: "Last changed",
  order: "Position in lists",
  organizer: "Organizer",
  path: "Address",
  slug: "Short name",
  start: "Starts",
  tagline: "Tagline",
  tags: "Tags",
  timezone: "Time zone",
  venue: "Place",
  virtualUrl: "Online link",
  website: "Website",
};

const DATES = new Set(["date", "modified", "start", "end"]);
const ADVANCED = new Set(["id", "slug", "path", "modified", "timezone"]);
/** Changing an address takes a redirect: that's "Change address". */
const READONLY = new Set(["id", "slug", "path"]);

/** "2026-01-21 18:30:00" or "2026-01-21T18:30:00" as a date picker wants it. */
function toPicker(value: string): string | null {
  const m = value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return m && `${m[1]}T${m[2]}`;
}

/** A picked date, written the way the file wrote the one it replaces. */
function fromPicker(picked: string, original: string): string {
  const seconds = /\d{2}:\d{2}:\d{2}/.test(original) ? ":00" : "";
  return picked.replace("T", original.includes("T") ? "T" : " ") + seconds;
}

/** A venue as the form for a new event writes it. */
const isJustName = (value: unknown): value is { name: string } =>
  JSON.stringify(Object.keys(Object(value))) === '["name"]' &&
  typeof (value as { name: unknown }).name === "string";

function fieldFor(key: string, value: unknown): Omit<FieldSpec, "advanced"> {
  if (key === "recurrence")
    return {
      key,
      kind: "recurrence",
      initial: (value ?? null) as Recurrence | null,
    };
  if (READONLY.has(key)) return { key, kind: "readonly", initial: `${value}` };
  if (typeof value === "boolean")
    return { key, kind: "switch", initial: value };
  if (typeof value === "string") {
    const picked = DATES.has(key) ? toPicker(value) : null;
    return picked
      ? { key, kind: "datetime", initial: picked }
      : { key, kind: "text", initial: value };
  }
  if (typeof value === "number")
    return { key, kind: "number", initial: `${value}` };
  if (Array.isArray(value) && value.every((x) => typeof x === "string"))
    return { key, kind: "list", initial: value.join(", ") };
  if (key === "venue" && isJustName(value))
    return { key, kind: "place", initial: value.name };
  // Anything else, such as a venue with an address, can be seen here and edited
  // in git.
  return { key, kind: "readonly", initial: JSON.stringify(value) };
}

export function classify(frontmatter: Record<string, unknown>): FieldSpec[] {
  const entries = Object.entries(frontmatter).filter(
    ([key, value]) => key !== "title" && value !== null && value !== undefined,
  );
  // Any event can be made to repeat.
  if ("start" in frontmatter && !frontmatter.recurrence)
    entries.push(["recurrence", null]);
  return entries
    .map(([key, value]) => {
      const field = fieldFor(key, value);
      return {
        ...field,
        advanced:
          ADVANCED.has(key) ||
          (field.kind === "readonly" && typeof value === "object"),
      };
    })
    .sort((a, b) => Number(a.advanced) - Number(b.advanced));
}

/** The frontmatter to save: `original`, with the fields that were changed. */
export function buildFrontmatter(
  original: Record<string, unknown>,
  specs: FieldSpec[],
  values: Record<string, FieldValue>,
  timezone: string,
): Record<string, unknown> {
  const out = { ...original };
  for (const { key, kind, initial } of specs) {
    const value = values[key];
    if (value === undefined || value === initial) continue;
    if (kind === "recurrence" && value === null) delete out[key];
    else if (kind === "place") {
      const name = String(value).trim();
      if (name) out[key] = { name };
      else delete out[key];
    } else if (kind === "datetime")
      out[key] = fromPicker(String(value), String(original[key]));
    else if (kind === "list")
      out[key] = String(value)
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    else if (kind === "number") {
      // Emptied, or left half typed: keep the number it had.
      if (/\d/.test(String(value))) out[key] = Number(value);
    } else out[key] = value;
  }
  if ("modified" in out && !values.modified) out.modified = nowIn(timezone);
  return out;
}

export function FrontmatterForm({
  specs,
  values,
  timezone,
  onChange,
}: {
  specs: FieldSpec[];
  values: Record<string, FieldValue>;
  timezone: string;
  onChange: (key: string, value: FieldValue) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  /** Null is a value here: an event that has stopped repeating. */
  const valueOf = (s: FieldSpec) =>
    s.key in values ? values[s.key] : s.initial;
  const recurrence = specs.find((s) => s.kind === "recurrence");
  const start = specs.find((s) => s.key === "start");
  const advanced = specs.filter((s) => s.advanced);

  const field = (s: FieldSpec) => {
    const label = LABELS[s.key] ?? s.key;
    const value = valueOf(s);
    if (s.kind === "readonly")
      return (
        <div key={s.key} className="fmField">
          <span>{label}</span>
          <span className="ro">{String(value)}</span>
        </div>
      );
    if (s.kind === "switch")
      return (
        <label key={s.key} className="fmField">
          <span aria-hidden="true">{label}</span>
          <Switch
            label={label}
            on={value === true}
            onChange={(on) => onChange(s.key, on)}
          />
        </label>
      );
    return (
      <label key={s.key} className="fmField">
        <span>
          {label}
          {s.kind === "list" && ", separated by commas"}
        </span>
        <input
          type={s.kind === "datetime" ? "datetime-local" : "text"}
          inputMode={s.kind === "number" ? "decimal" : undefined}
          value={String(value)}
          onChange={(e) => {
            const next = e.target.value;
            // The picker gives "" while a date is incomplete.
            if (s.kind === "datetime" && !next) return;
            if (s.kind === "number" && !/^-?\d*\.?\d*$/.test(next)) return;
            onChange(s.key, next);
          }}
        />
      </label>
    );
  };

  return (
    <div className="fm">
      {specs.filter((s) => !s.advanced && s !== recurrence).map(field)}
      {recurrence && (
        <RecurrenceField
          value={valueOf(recurrence) as Recurrence | null}
          start={start ? String(valueOf(start)) : ""}
          timezone={timezone}
          onChange={(next) => onChange(recurrence.key, next)}
        />
      )}
      {advanced.length > 0 && (
        <button
          type="button"
          className="fmAdvancedToggle"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
        >
          <span aria-hidden="true">{showAll ? "▾" : "▸"}</span> More details
        </button>
      )}
      {showAll && advanced.map(field)}
    </div>
  );
}
