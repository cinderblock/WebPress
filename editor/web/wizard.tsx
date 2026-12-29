/**
 * Adds a page, post, or event.
 *
 * It asks what kind of thing it is before anything else: whether an event
 * repeats decides where its file goes. And it shows the address before creating
 * anything, since changing that later takes a redirect.
 */

import { useMemo, useState } from "react";
import {
  InvalidNewItem,
  planNewItem,
  type NewItemInput,
  type NewKind,
} from "../src/content/new-item";
import { HOME_PATH } from "../src/content/urls";
import type { Listing, SiteApi } from "./api";
import { Segmented, Switch } from "./controls";
import { todayIn } from "./dates";
import { Picker } from "./picker";

const KINDS: { kind: NewKind; label: string; icon: string; blurb: string }[] = [
  {
    kind: "page",
    label: "Page",
    icon: "📄",
    blurb: "Something that stays, like an About page or a guide.",
  },
  {
    kind: "post",
    label: "Post",
    icon: "📰",
    blurb: "News or a write-up, with a date. It goes on the blog.",
  },
  {
    kind: "event",
    label: "One-time event",
    icon: "📅",
    blurb: "It happens once, and goes on the calendar.",
  },
  {
    kind: "series",
    label: "Repeating event",
    icon: "🔁",
    blurb: "It happens on a schedule, and the calendar fills in the dates.",
  },
];

export function Wizard({
  api,
  base,
  production,
  listing,
  onCreated,
  onCancel,
}: {
  api: SiteApi;
  base: string;
  production: string;
  listing: Listing;
  onCreated: (path: string) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<NewKind | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => todayIn(listing.timezone));
  const [startTime, setStartTime] = useState("18:00");
  const [endTime, setEndTime] = useState("19:30");
  const [parent, setParent] = useState("");
  const [venue, setVenue] = useState("");
  const [isVirtual, setIsVirtual] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [summary, setSummary] = useState("");
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isEvent = kind === "event" || kind === "series";
  const input: NewItemInput | null = kind && {
    kind,
    title,
    draft,
    ...(kind === "page" ? { parent } : { date }),
    ...(kind === "post" ? { summary } : {}),
    ...(isEvent ? { startTime, endTime, venue, isVirtual, categories } : {}),
  };

  let url = "";
  let problem = "";
  if (input)
    try {
      url = planNewItem(input, listing).url;
    } catch (e) {
      if (!(e instanceof InvalidNewItem)) throw e;
      problem = e.message;
    }

  const parents = useMemo(
    () => [
      { value: "", label: "Top level" },
      ...listing.items
        .filter((p) => p.startsWith("content/pages/") && p !== HOME_PATH)
        .map((p) => p.slice("content/pages/".length, -".md".length))
        .map((p) => ({ value: p, label: `/${p}` })),
    ],
    [listing],
  );
  const offered = listing.categories.filter((c) => !c.retired);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!input) return;
    setBusy(true);
    setError("");
    try {
      onCreated((await api.create({ base, ...input })).path);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const kinds = KINDS.filter((k) => listing.kinds.includes(k.kind));
  const chosen = KINDS.find((k) => k.kind === kind);
  if (!chosen)
    return (
      <div className="wiz">
        <h2>What are you adding?</h2>
        <ul className="wiz__kinds">
          {kinds.map((k) => (
            <li key={k.kind}>
              <button type="button" onClick={() => setKind(k.kind)}>
                <span className="wiz__icon" aria-hidden="true">
                  {k.icon}
                </span>
                <span>
                  <b>{k.label}</b>
                  <span className="wiz__blurb">{k.blurb}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="wiz__actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    );

  return (
    <form className="wiz" onSubmit={create}>
      <h2>New {chosen.label.toLowerCase()}</h2>

      <label className="wiz__field">
        <span>Title</span>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>

      {kind === "page" && (
        <div className="wiz__field">
          <span aria-hidden="true">Under</span>
          <Picker
            className="pick--block"
            label="Under"
            showLabel={false}
            placeholder="Filter pages"
            value={parent}
            options={parents}
            onChange={setParent}
          />
        </div>
      )}

      {kind !== "page" && (
        <label className="wiz__field">
          <span>{kind === "series" ? "First date" : "Date"}</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      )}

      {isEvent && (
        <>
          <div className="wiz__row">
            <label className="wiz__field">
              <span>Starts</span>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </label>
            <label className="wiz__field">
              <span>Ends</span>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </label>
          </div>
          <label className="wiz__field">
            <span>Place (optional)</span>
            <input value={venue} onChange={(e) => setVenue(e.target.value)} />
          </label>
          <label className="wiz__check">
            <Switch
              label="People can join online"
              on={isVirtual}
              onChange={setIsVirtual}
            />
            <span aria-hidden="true">People can join online</span>
          </label>
        </>
      )}

      {kind === "post" && (
        <label className="wiz__field">
          <span>Summary (optional)</span>
          <textarea
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="A sentence or two, for the list of posts."
          />
        </label>
      )}

      {isEvent && offered.length > 0 && (
        <div className="wiz__field">
          <span aria-hidden="true">Categories</span>
          <Segmented
            label="Categories"
            options={offered.map((c) => ({ value: c.label, label: c.label }))}
            selected={categories}
            onPress={(label) =>
              setCategories((had) =>
                had.includes(label)
                  ? had.filter((x) => x !== label)
                  : [...had, label],
              )
            }
          />
          {offered
            .filter((c) => c.note && categories.includes(c.label))
            .map((c) => (
              <p key={c.label} className="wiz__note">
                <b>{c.label}:</b> {c.note}
              </p>
            ))}
        </div>
      )}

      {base === production && (
        <label className="wiz__check">
          <Switch label="Keep off the site" on={draft} onChange={setDraft} />
          <span>
            <span aria-hidden="true">Keep off the site</span>
            <span className="wiz__hint">
              It won&rsquo;t appear on the site, even once your changes are
              approved, until you turn this off.
            </span>
          </span>
        </label>
      )}

      {url ? (
        <p className="wiz__url">
          Its address will be <code>{url}</code>
        </p>
      ) : (
        title && <p className="wiz__url">{problem}</p>
      )}
      {error && (
        <p className="msg err" role="alert">
          {error}
        </p>
      )}

      <div className="wiz__actions">
        <button type="button" onClick={() => setKind(null)}>
          Back
        </button>
        <button type="submit" className="save" disabled={busy || !url}>
          {busy ? "Creating…" : `Create ${chosen.label.toLowerCase()}`}
        </button>
      </div>
    </form>
  );
}
