/**
 * Every branch, with a link to its own copy of the site and enough about it to
 * tell it from the others.
 *
 * A `<dialog>`, so what's being edited stays open underneath, and the browser
 * takes care of focus and the Escape key.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { BranchInfo, SiteApi } from "./api";
import { ago } from "./dates";

export function BranchBrowser({
  api,
  base,
  production,
  onPick,
  onClose,
}: {
  api: SiteApi;
  /** The branch being edited. */
  base: string;
  production: string;
  onPick: (branch: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [branches, setBranches] = useState<BranchInfo[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      api.branchInfo().then(
        (found) => setBranches(found.branches),
        (e: Error) => setError(e.message),
      ),
    [api],
  );
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    void load();
  }, [load]);

  const pick = (name: string) => {
    onPick(name);
    onClose();
  };

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      pick((await api.createBranch(newName.trim(), base)).branch);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  // The live site, then branches, then people's drafts. Newest first in each.
  const rank = (b: BranchInfo) => (b.isProduction ? 0 : b.draft ? 2 : 1);
  const date = (b: BranchInfo) => b.commit?.committedDate ?? "";
  const wanted = query.trim().toLowerCase();
  const shown = branches
    ?.filter((b) =>
      [b.name, b.commit?.subject ?? ""].some((s) =>
        s.toLowerCase().includes(wanted),
      ),
    )
    .sort((a, b) => rank(a) - rank(b) || date(b).localeCompare(date(a)));

  return (
    <dialog
      className="br"
      ref={dialog}
      onClose={onClose}
      aria-labelledby="br-title"
    >
      <header className="br__head">
        <h2 id="br-title">Branches</h2>
        <p className="br__blurb">
          Each branch has its own complete copy of the site. A preview catches
          up a minute or two after each save.
        </p>
        <button
          type="button"
          className="br__x"
          onClick={onClose}
          aria-label="Close"
        >
          ✕
        </button>
      </header>

      <input
        className="br__filter"
        type="search"
        placeholder="Filter branches"
        aria-label="Filter branches"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && (
        <p className="br__error" role="alert">
          {error}
        </p>
      )}

      <div className="br__list">
        {!shown && !error && <p className="br__none">Loading…</p>}
        {shown?.length === 0 && <p className="br__none">Nothing matches.</p>}
        {shown?.map((b) => (
          <Branch
            key={b.name}
            branch={b}
            current={
              b.name === base ||
              (b.draft?.mine === true && b.draft.base === base)
            }
            production={production}
            onPick={pick}
          />
        ))}
      </div>

      <form className="br__new" onSubmit={create}>
        <label htmlFor="br-new">
          New branch from <code>{base}</code>
        </label>
        <input
          id="br-new"
          value={newName}
          placeholder="new-design"
          onChange={(e) => setNewName(e.target.value)}
        />
        <button type="submit" disabled={busy || !newName.trim()}>
          {busy ? "Creating…" : "Create"}
        </button>
      </form>
    </dialog>
  );
}

/** "2 changes ahead of master, 1 behind." */
function distance({ ahead, behind }: BranchInfo, from: string): string | null {
  const count = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;
  if (ahead)
    return `${count(ahead)} ahead of ${from}${behind ? `, ${behind} behind` : ""}.`;
  return behind ? `${count(behind)} behind ${from}.` : null;
}

function Branch({
  branch: b,
  current,
  production,
  onPick,
}: {
  branch: BranchInfo;
  current: boolean;
  production: string;
  onPick: (branch: string) => void;
}) {
  const pullState = b.pull?.isDraft ? "draft" : b.pull?.state.toLowerCase();
  // Your own draft opens by editing the branch it's a draft of.
  const target = b.draft?.mine ? b.draft.base : b.name;

  return (
    <article
      className={`br__row${current ? " is-current" : ""}`}
      data-branch={b.name}
    >
      <div className="br__title">
        <code className="br__name">{b.name}</code>
        {b.isProduction && (
          <span className="br__tag br__tag--live">Live site</span>
        )}
        {b.draft && (
          <span className="br__tag">
            {b.draft.mine ? "Your draft" : `Draft by ${b.draft.who}`}
          </span>
        )}
      </div>
      {b.commit && (
        <p className="br__commit">
          {b.commit.subject}
          <span className="br__meta">
            {" "}
            {b.commit.author && `${b.commit.author}, `}
            {ago(b.commit.committedDate)}
          </span>
        </p>
      )}
      <p className="br__meta">
        {b.draft && `Draft of ${b.draft.base}. `}
        {!b.isProduction &&
          (distance(b, production) ?? `The same as ${production}.`)}
      </p>
      <div className="br__actions">
        <a
          className="br__link"
          href={b.previewUrl}
          target="_blank"
          rel="noreferrer"
        >
          {b.isProduction ? "Open the live site" : "Open preview"} ↗
        </a>
        {b.pull && (
          <a
            className="br__link"
            href={b.pull.url}
            target="_blank"
            rel="noreferrer"
          >
            Pull request #{b.pull.number} ({pullState}) ↗
          </a>
        )}
        <button
          type="button"
          className="br__use"
          disabled={current}
          onClick={() => onPick(target)}
        >
          {current
            ? b.draft
              ? "Editing this draft"
              : "Editing this"
            : b.draft?.mine
              ? "Continue your draft"
              : "Edit this branch"}
        </button>
      </div>
    </article>
  );
}
