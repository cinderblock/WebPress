/**
 * When an event repeats: the days, dates it skips, and extra ones, without
 * anyone having to read a repeat rule.
 *
 * The dates it previews come from the code the site is built with, so they are
 * the ones the calendar will show.
 */

import { useMemo, useState } from "react";
import {
  describeRecurrence,
  occurrences,
  WEEKDAYS,
  type Recurrence,
  type Weekday,
} from "webpress/plugins/events/recurrence";
import { Segmented, Switch } from "./controls";
import { prettyDate, todayIn } from "./dates";
import {
  canEdit,
  toDraft,
  toRRule,
  weekdayOfDate,
  type RuleDraft,
} from "./recurrence-model";

const DAYS: { value: Weekday; label: string }[] = [
  { value: "SU", label: "Sun" },
  { value: "MO", label: "Mon" },
  { value: "TU", label: "Tue" },
  { value: "WE", label: "Wed" },
  { value: "TH", label: "Thu" },
  { value: "FR", label: "Fri" },
  { value: "SA", label: "Sat" },
];
const NTHS = [
  { value: 1, label: "1st" },
  { value: 2, label: "2nd" },
  { value: 3, label: "3rd" },
  { value: 4, label: "4th" },
  { value: 5, label: "5th" },
  { value: -1, label: "Last" },
];
const INTERVALS = [
  { value: 1, label: "Every week" },
  { value: 2, label: "Every other week" },
  { value: 3, label: "Every 3 weeks" },
  { value: 4, label: "Every 4 weeks" },
];
const FREQS = [
  { value: "WEEKLY" as const, label: "Weekly" },
  { value: "MONTHLY" as const, label: "Monthly" },
];

/** `x` added to or taken out of `list`, which never ends up empty. */
function toggled<T>(list: T[], x: T): T[] {
  if (!list.includes(x)) return [...list, x];
  return list.length > 1 ? list.filter((y) => y !== x) : list;
}

export function RecurrenceField({
  value,
  start,
  timezone,
  onChange,
}: {
  value: Recurrence | null;
  /** The event's `start`, which is the first date it can happen. */
  start: string;
  timezone: string;
  onChange: (next: Recurrence | null) => void;
}) {
  const first = start.slice(0, 10);
  const weekday = weekdayOfDate(first);
  const editable = value === null || canEdit(value.rrule);

  const upcoming = useMemo(() => {
    if (!value) return [];
    const today = todayIn(timezone);
    const from = first < today ? today : first;
    const to = new Date(Date.parse(`${from}T00:00:00Z`) + 400 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    try {
      return occurrences(value, first, from, to).slice(0, 6);
    } catch {
      return [];
    }
  }, [value, first, timezone]);

  return (
    <div className="rec">
      <label className="rec__enable">
        <Switch
          label="This event repeats"
          on={value !== null}
          onChange={(on) =>
            onChange(on ? { rrule: toRRule(toDraft(null, weekday)) } : null)
          }
        />
        <span>
          <b>This event repeats</b>
          {value && <em>: {describeRecurrence(value)}</em>}
        </span>
      </label>

      {value && editable && (
        <Rule
          draft={toDraft(value.rrule, weekday)}
          onChange={(draft) => onChange({ ...value, rrule: toRRule(draft) })}
        />
      )}
      {value && !editable && (
        <p className="rec__none">
          This event has a repeat rule that can&rsquo;t be edited here:{" "}
          <code>{value.rrule}</code>. To replace it, turn repeating off and on
          again.
        </p>
      )}
      {value && <Exceptions value={value} onChange={onChange} />}

      {value && (
        <div className="rec__preview">
          <span className="rec__label">Next dates</span>
          {upcoming.length ? (
            <ol>
              {upcoming.map((d) => (
                <li key={d}>{prettyDate(d)}</li>
              ))}
            </ol>
          ) : (
            <p className="rec__none">
              There are no dates coming up. Check the days and when it ends.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Rule({
  draft,
  onChange,
}: {
  draft: RuleDraft;
  onChange: (next: RuleDraft) => void;
}) {
  const update = (patch: Partial<RuleDraft>) =>
    onChange({ ...draft, ...patch });
  const weekly = draft.freq === "WEEKLY";

  return (
    <>
      <div className="rec__row">
        <div className="rec__field">
          <span>Repeats</span>
          <Segmented
            label="Repeats"
            options={FREQS}
            selected={[draft.freq]}
            onPress={(freq) =>
              freq !== draft.freq &&
              // A monthly rule has one weekday, and an interval of 2 would now
              // mean every other month.
              update({ freq, interval: 1, days: draft.days.slice(0, 1) })
            }
          />
        </div>
        <div className="rec__field">
          <span>{weekly ? "How often" : "Which ones"}</span>
          {weekly ? (
            <Segmented
              label="How often"
              options={INTERVALS}
              selected={[draft.interval]}
              onPress={(interval) => update({ interval })}
            />
          ) : (
            <Segmented
              label="Which ones"
              options={NTHS}
              selected={draft.nths}
              onPress={(n) => update({ nths: toggled(draft.nths, n) })}
            />
          )}
        </div>
      </div>
      <div className="rec__row">
        <div className="rec__field">
          <span>{weekly ? "On these days" : "On this day"}</span>
          <Segmented
            label={weekly ? "On these days" : "On this day"}
            options={DAYS}
            selected={draft.days}
            onPress={(day) =>
              update({
                days: weekly
                  ? toggled(draft.days, day).sort(
                      (a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b),
                    )
                  : [day],
              })
            }
          />
        </div>
        <label>
          <span>Last date (optional)</span>
          <input
            type="date"
            value={draft.until}
            onChange={(e) => update({ until: e.target.value })}
          />
        </label>
      </div>
    </>
  );
}

/** Dates it doesn't happen on, and extra ones that it does. */
function Exceptions({
  value,
  onChange,
}: {
  value: Recurrence;
  onChange: (next: Recurrence) => void;
}) {
  const set = (key: "exdate" | "rdate", dates: string[]) => {
    const next = { ...value, [key]: dates };
    if (!dates.length) delete next[key];
    onChange(next);
  };
  const skipped = value.exdate ?? [];
  const extra = value.rdate ?? [];

  return (
    <>
      <div className="rec__row">
        <AddDate
          label="Skip a date"
          button="Skip"
          onAdd={(d) => set("exdate", [...new Set([...skipped, d])])}
        />
        <AddDate
          label="Add an extra date"
          button="Add"
          onAdd={(d) => set("rdate", [...new Set([...extra, d])])}
        />
      </div>
      {skipped.length + extra.length > 0 && (
        <div className="rec__chips">
          {skipped.map((d) => (
            <span key={`skip-${d}`} className="rec__chip rec__chip--skip">
              Skipped: {prettyDate(d)}
              <button
                type="button"
                aria-label={`Don't skip ${prettyDate(d)}`}
                onClick={() =>
                  set(
                    "exdate",
                    skipped.filter((x) => x !== d),
                  )
                }
              >
                ×
              </button>
            </span>
          ))}
          {extra.map((d) => (
            <span key={`add-${d}`} className="rec__chip rec__chip--add">
              Extra: {prettyDate(d)}
              <button
                type="button"
                aria-label={`Remove ${prettyDate(d)}`}
                onClick={() =>
                  set(
                    "rdate",
                    extra.filter((x) => x !== d),
                  )
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function AddDate({
  label,
  button,
  onAdd,
}: {
  label: string;
  button: string;
  onAdd: (date: string) => void;
}) {
  const [date, setDate] = useState("");
  return (
    <div className="rec__field">
      <span aria-hidden="true">{label}</span>
      <span className="rec__add">
        <input
          type="date"
          aria-label={label}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <button
          type="button"
          disabled={!date}
          onClick={() => {
            onAdd(date);
            setDate("");
          }}
        >
          {button}
        </button>
      </span>
    </div>
  );
}
