/**
 * The editor. `App` finds out who is signed in and which sites they have, and
 * `SiteEditor` edits one of them.
 */

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { HOME_PATH, urlForContentPath } from "../src/content/urls";
import {
  getInvite,
  getMe,
  SaveConflict,
  SignedOut,
  siteApi,
  type Content,
  type Finding,
  type Item,
  type Listing,
  type Me,
  type SiteInfo,
  type Status,
  whenSignedOut,
} from "./api";
import { AskName } from "./ask";
import { BranchBrowser } from "./branches";
import type { EditorHandle } from "./editors/handle";
import { Wysiwyg } from "./editors/wysiwyg";
import { FileList } from "./filelist";
import {
  buildFrontmatter,
  classify,
  FrontmatterForm,
  type FieldValue,
} from "./frontmatter";
import { Picker, type PickerOption } from "./picker";
import { Wizard } from "./wizard";

// Monaco is several megabytes, so it loads when someone first needs it.
const Raw = lazy(() =>
  import("./editors/raw").then((m) => ({ default: m.Raw })),
);

// An editor behind Cloudflare Access never needs these.
const screens = () => import("./signin/screens");
const SignIn = lazy(() => screens().then((m) => ({ default: m.SignIn })));
const Welcome = lazy(() => screens().then((m) => ({ default: m.Welcome })));
const SignInAgain = lazy(() =>
  screens().then((m) => ({ default: m.SignInAgain })),
);

/**
 * The editor's license, the AGPL, entitles everyone who uses it to its source.
 * If you change the editor, point this at your version.
 */
const SOURCE_URL = "https://github.com/cinderblock/WebPress";

/** The token in a sign-in link: `/#invite=…`. */
const inviteToken = () =>
  new URLSearchParams(window.location.hash.slice(1)).get("invite");

const forgetInvite = () =>
  window.history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search,
  );

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [invite, setInvite] = useState<{ token: string; name: string }>();
  /** Something to say above the button to sign in. */
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [siteId, setSiteId] = useState(() =>
    new URLSearchParams(window.location.search).get("site"),
  );

  /** Find out who is signed in, which may be somebody else than before. */
  async function load() {
    try {
      const now = await getMe();
      if (me && me.email !== now.email) return window.location.reload();
      setMe(now);
      setSignedOut(false);
      setInvite(undefined);
      setNote("");
      if (now.signIn === "passkey")
        void import("./signin/client").then((m) => m.renew());
    } catch (e) {
      if (!(e instanceof SignedOut)) setError((e as Error).message);
    }
  }

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    whenSignedOut(() => setSignedOut(true));
    void (async () => {
      const token = inviteToken();
      if (token)
        try {
          const { name } = await getInvite(token);
          return setInvite({ token, name });
        } catch (e) {
          // They may have followed an old link, and have a passkey already.
          forgetInvite();
          setNote((e as Error).message);
        }
      await load();
    })();
    // Once, when the page opens.
  }, []);

  async function signOut() {
    const client = await import("./signin/client");
    await client.signOut();
    setMe(null);
    setSignedOut(true);
  }

  function pickSite(id: string) {
    setSiteId(id);
    // What the old address pointed at was in the other site.
    window.history.replaceState(null, "", `?site=${encodeURIComponent(id)}`);
  }

  if (error)
    return (
      <p className="msg err alone" role="alert">
        {error}
      </p>
    );
  if (invite)
    return (
      <Suspense>
        <Welcome
          {...invite}
          onDone={() => {
            forgetInvite();
            void load();
          }}
          onHasPasskey={(why) => {
            forgetInvite();
            setInvite(undefined);
            setNote(why);
            setSignedOut(true);
          }}
        />
      </Suspense>
    );
  if (!me)
    return signedOut ? (
      <Suspense>
        <SignIn note={note} onDone={load} />
      </Suspense>
    ) : (
      <p className="msg alone" role="status">
        Loading…
      </p>
    );

  const site = siteId ? me.sites.find((s) => s.id === siteId) : me.sites[0];
  if (!site)
    return (
      <div className="door">
        {me.sites.length ? (
          <p>
            You&rsquo;re signed in as {me.email}, who can&rsquo;t edit &ldquo;
            {siteId}&rdquo;.{" "}
            <a href="/">
              {me.sites.length > 1 ? "Go to your sites" : "Go to your site"}
            </a>
          </p>
        ) : (
          <p>
            You&rsquo;re signed in as {me.email}, and have no site to edit yet.
            Ask whoever runs the editor to add yours.
          </p>
        )}
        {me.signIn === "passkey" && (
          <button
            type="button"
            className="primary"
            onClick={() => signOut().catch((e: Error) => setError(e.message))}
          >
            Sign out
          </button>
        )}
      </div>
    );
  return (
    <>
      {signedOut && (
        <Suspense>
          <SignInAgain onDone={load} />
        </Suspense>
      )}
      <SiteEditor
        key={site.id}
        me={me}
        site={site}
        onPickSite={pickSite}
        onSignOut={signOut}
      />
    </>
  );
}

interface Message {
  ok: boolean;
  text: string;
  link?: { href: string; text: string };
}

/** The open file, with the edits to it that aren't in its text. */
interface Open {
  item: Item;
  /** Another file, or this one again: anything that needs fresh editors. */
  version: number;
  title: string;
  fields: Record<string, FieldValue>;
  /** The text the current editor started from. */
  body: string;
  mode: "rich" | "source";
}

const titleOf = (item: Item) =>
  item.kind === "markdown" ? String(item.frontmatter.title ?? "") : "";

let versions = 0;
const opened = (item: Item): Open => ({
  item,
  version: ++versions,
  title: titleOf(item),
  fields: {},
  body: item.kind === "markdown" ? item.body : item.text,
  mode: item.kind === "markdown" ? "rich" : "source",
});

/** Branches in no folder first, then each folder's together. */
function branchOptions(branches: string[]): PickerOption[] {
  const split = branches.map((value) => {
    const at = value.indexOf("/");
    return at === -1
      ? { value, label: value }
      : { value, label: value.slice(at + 1), group: value.slice(0, at) };
  });
  return split.sort(
    (a, b) =>
      (a.group ?? "").localeCompare(b.group ?? "") ||
      a.label.localeCompare(b.label),
  );
}

const isDraft = (branch: string) => branch.startsWith("draft/");

const siteOptions = (sites: SiteInfo[]): PickerOption[] =>
  sites.map(({ id, origin }) => ({ value: id, label: new URL(origin).host }));

function SiteEditor({
  me,
  site,
  onPickSite,
  onSignOut,
}: {
  me: Me;
  site: SiteInfo;
  onPickSite: (id: string) => void;
  onSignOut: () => Promise<void>;
}) {
  const api = useMemo(() => siteApi(site.id), [site.id]);
  const production = site.productionBranch;

  const [branches, setBranches] = useState<string[]>([production]);
  const [base, setBase] = useState(production);
  const [listing, setListing] = useState<Listing | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState<Open | null>(null);

  const [adding, setAdding] = useState(false);
  const [browsing, setBrowsing] = useState(() =>
    new URLSearchParams(window.location.search).has("branches"),
  );
  /** Which question is showing in the page. */
  const [asking, setAsking] = useState<"address" | "branch" | "discard" | null>(
    null,
  );
  const [conflict, setConflict] = useState(false);
  /** What someone tried to do that would have lost unsaved edits. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);

  const editor = useRef<EditorHandle>(null);
  /** The text was changed in an editor that has since been switched away from. */
  const changedBefore = useRef(false);
  /** Counts loads, so a slow answer can't replace a newer one. */
  const loads = useRef(0);

  const fail = (e: unknown) =>
    setMessage({ ok: false, text: (e as Error).message });

  const isUnsaved = () =>
    open !== null &&
    (changedBefore.current ||
      (editor.current?.isChanged() ?? false) ||
      open.title !== titleOf(open.item) ||
      Object.keys(open.fields).length > 0);

  /** Do something that closes the open file, once its edits are dealt with. */
  const leave = (next: () => void) => {
    if (isUnsaved()) setLeaving(() => next);
    else next();
  };

  // Closing the tab is the one way out that this page can't ask about itself.
  const unsaved = useRef(isUnsaved);
  unsaved.current = isUnsaved;
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (unsaved.current()) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  function show(item: Item | null) {
    changedBefore.current = false;
    setOpen(item && opened(item));
    setAdding(false);
    setAsking(null);
    setConflict(false);
    setLeaving(null);
  }

  /** Open a file. Says so if it can't, and leaves what was open. */
  async function openFile(path: string, on = base) {
    const load = ++loads.current;
    try {
      const item = await api.item(on, path);
      if (load === loads.current) show(item);
    } catch (e) {
      if (load === loads.current) fail(e);
    }
  }

  const refresh = useCallback(
    async (on: string) => {
      const [list, state] = await Promise.all([api.list(on), api.status(on)]);
      return { list, state };
    },
    [api],
  );

  /** Edit a branch, and open one of its files if given. */
  async function openBranch(name: string, path?: string) {
    const load = ++loads.current;
    show(null);
    setBase(name);
    setBranches((had) => (had.includes(name) ? had : [...had, name]));
    setListing(null);
    setStatus(null);
    setMessage(null);
    setFindings([]);
    try {
      const { list, state } = await refresh(name);
      if (load !== loads.current) return;
      setListing(list);
      setStatus(state);
      if (path) await openFile(path, name);
      return list;
    } catch (e) {
      if (load === loads.current) fail(e);
    }
  }

  /** The file a link into the editor asks for: `?url=/about` or `?path=…`. */
  async function linkedFile(list: Listing): Promise<string | undefined> {
    const query = new URLSearchParams(window.location.search);
    const path = query.get("path");
    if (path) return list.items.find((p) => p === path) ?? path;
    const url = query.get("url")?.replace(/(.)\/+$/, "$1");
    if (!url) return undefined;
    const named = list.items.find((p) => urlForContentPath(p) === url);
    if (named) return named;

    // A file can give itself an address that its name doesn't.
    const folders = new Set(
      list.items.map((p) => p.slice(0, p.lastIndexOf("/"))),
    );
    const found = await Promise.all(
      [...folders].map((dir) => api.meta(production, dir)),
    );
    const match = found
      .flatMap(({ meta }) => Object.entries(meta))
      .find(([, m]) => m.url?.replace(/(.)\/+$/, "$1") === url);
    if (!match) throw new Error(`There is nothing to edit at ${url}.`);
    return match[0];
  }

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    document.title = "WebPress Editor";
    api
      .branches()
      .then(({ branches: all }) =>
        setBranches((had) => [
          ...new Set([...had, ...all.filter((b) => !isDraft(b))]),
        ]),
      )
      .catch(fail);
    void (async () => {
      const list = await openBranch(production);
      if (!list) return;
      document.title = `${list.name} | WebPress Editor`;
      try {
        const path = await linkedFile(list);
        if (path) await openFile(path, production);
      } catch (e) {
        fail(e);
      }
    })();
    // Once, when the editor opens.
  }, []);

  /** Run something with the buttons off, and show what went wrong if it does. */
  async function during(what: string, work: () => Promise<void>) {
    setBusy(what);
    setMessage(null);
    try {
      await work();
    } catch (e) {
      if (e instanceof SaveConflict) setConflict(true);
      else fail(e);
    } finally {
      setBusy(null);
    }
  }

  async function reloadLists() {
    const { list, state } = await refresh(base);
    setListing(list);
    setStatus(state);
  }

  function contentOf({ item, title, fields, body }: Open): Content {
    const text = editor.current?.getValue() ?? body;
    if (item.kind === "json") return { text };
    const frontmatter = buildFrontmatter(
      item.frontmatter,
      classify(item.frontmatter),
      fields,
      listing!.timezone,
    );
    if (title !== titleOf(item)) frontmatter.title = title;
    return { frontmatter, body: text };
  }

  /** @returns Whether it was saved. */
  async function save(): Promise<boolean> {
    if (!open) return false;
    let saved = false;
    await during("save", async () => {
      const { item, version } = open;
      const content = contentOf(open);
      const { path, sha } = item;
      const result = await api.save({ base, path, sha, ...content });
      saved = true;
      setConflict(false);
      changedBefore.current = false;
      editor.current?.markSaved(
        "text" in content ? content.text : content.body,
      );

      // Anything typed while it was saving stays an unsaved edit.
      setOpen((now) => {
        if (now?.version !== version) return now;
        const kept = Object.entries(now.fields).filter(
          ([key, value]) => open.fields[key] !== value,
        );
        return {
          ...now,
          fields: Object.fromEntries(kept),
          item: { ...now.item, ...content, sha: result.sha, fromDraft: true },
        } as Open;
      });
      setFindings(result.findings);
      const notes = [
        "Saved to your draft.",
        result.fixed === 1 && "Fixed one style problem.",
        result.fixed > 1 && `Fixed ${result.fixed} style problems.`,
        ...result.warnings,
        "The preview takes a minute or two to update.",
      ];
      setMessage({
        ok: true,
        text: notes.filter(Boolean).join(" "),
        link: { href: result.previewUrl, text: "Open preview" },
      });
      setStatus(await api.status(base));
      // Show the text with its fixes, unless someone is already typing again.
      if (result.fixed && !editor.current?.isChanged()) await openFile(path);
    });
    return saved;
  }

  const changeAddress = (slug: string) =>
    during("address", async () => {
      const from = open!.item.path;
      const moved = await api.rename({ base, from, slug });
      await reloadLists();
      await openFile(moved.path);
      setMessage({
        ok: true,
        text: moved.redirected
          ? `Moved to ${moved.url}. ${moved.fromUrl} will redirect there.`
          : `Moved to ${moved.url}. It was never on the site, so its old address needs no redirect.`,
      });
    });

  /**
   * Keep both versions after a conflict: this one goes on a new branch, made
   * from the one that has the other version.
   */
  const saveToNewBranch = (name: string) =>
    during("branch", async () => {
      const { path } = open!.item;
      const content = contentOf(open!);
      const theirs = await api.item(base, path);
      const { draft } = await api.status(base);
      await api.createBranch(name, theirs.fromDraft ? draft : base);
      await api.save({ base: name, path, sha: theirs.sha, ...content });
      await openBranch(name, path);
      setMessage({ ok: true, text: `Your version is saved on ${name}.` });
    });

  const publish = () =>
    during("publish", async () => {
      // Edits that were just discarded shouldn't still be on the screen.
      if (open && isUnsaved()) await openFile(open.item.path);
      const { review } = await api.publish(base);
      if (!review) {
        // The draft is gone, and others' changes may have come in with it.
        await openBranch(base, open?.item.path);
        setMessage(
          base === production
            ? {
                ok: true,
                text: "Published. The live site takes a minute or two to update.",
                link: { href: site.origin, text: "Open the site" },
              }
            : {
                ok: true,
                text: `Added to ${base}. The live site hasn't changed.`,
              },
        );
        return;
      }
      setStatus(await api.status(base));
      setMessage({
        ok: true,
        text: "Sent for review. Your changes go live once someone approves them.",
        link: { href: review.url, text: `Pull request #${review.number}` },
      });
    });

  const discard = () =>
    during("discard", async () => {
      await api.discard(base);
      await openBranch(base);
      setMessage({
        ok: true,
        text: "Draft discarded. The live site hasn't changed.",
      });
    });

  function switchMode(mode: Open["mode"]) {
    if (!open || mode === open.mode) return;
    const body = editor.current?.getValue() ?? open.body;
    if (editor.current?.isChanged()) changedBefore.current = true;
    setOpen({ ...open, mode, body });
  }

  const changed = status?.changed ?? [];
  const changedPaths = useMemo(
    () => new Set(status?.changed.map((f) => f.path)),
    [status],
  );
  const files = changed.length === 1 ? "file" : "files";
  const [publishLabel, publishingLabel] =
    site.publish === "review"
      ? ["Send for review", "Sending…"]
      : base === production
        ? ["Publish", "Publishing…"]
        : [`Add to ${base}`, "Adding…"];
  const { item } = open ?? {};
  const frontmatter = item?.kind === "markdown" ? item.frontmatter : null;
  const canMove =
    item !== undefined &&
    item.path !== HOME_PATH &&
    urlForContentPath(item.path) !== null;

  return (
    <>
      <header>
        <b className="brand">{listing?.name ?? "WebPress"}</b>
        {me.sites.length > 1 && (
          <Picker
            className="pick--bar"
            label="Site"
            value={site.id}
            options={siteOptions(me.sites)}
            onChange={(id) => id !== site.id && leave(() => onPickSite(id))}
            placeholder="Filter sites"
          />
        )}
        <Picker
          className="pick--bar"
          label="Branch"
          value={base}
          options={branchOptions(branches)}
          onChange={(name) =>
            name !== base && leave(() => void openBranch(name))
          }
          placeholder="Filter branches"
          footer={(close) => (
            <button
              type="button"
              className="pick__action"
              onClick={() => {
                close();
                setBrowsing(true);
              }}
            >
              All branches and previews
            </button>
          )}
        />
        <button
          type="button"
          className="primary"
          onClick={() =>
            leave(() => {
              show(null);
              setAdding(true);
            })
          }
          disabled={busy !== null || !listing}
        >
          + New
        </button>
        <span className="who">{me.email}</span>
        {me.signIn === "passkey" && (
          <button
            type="button"
            className="out"
            onClick={() => leave(() => void during("sign-out", onSignOut))}
            disabled={busy !== null}
          >
            Sign out
          </button>
        )}
        <a
          className="source"
          href={SOURCE_URL}
          target="_blank"
          rel="noreferrer"
        >
          Source code
        </a>
      </header>

      {browsing && (
        <BranchBrowser
          api={api}
          base={base}
          production={production}
          onPick={(name) => leave(() => void openBranch(name))}
          onClose={() => setBrowsing(false)}
        />
      )}

      {me.unprotected && (
        <div className="alarm" role="alert">
          <b>
            Sign-in is off, so anyone who finds this editor can change the site.
          </b>{" "}
          {me.unprotected}, which is only for running it on your own computer.
        </div>
      )}

      {changed.length > 0 && (
        <div className="draftbar">
          <span>
            Your draft changes <b>{changed.length}</b> {files}.
          </span>
          {status!.previewUrl && (
            <a href={status!.previewUrl} target="_blank" rel="noreferrer">
              Preview ↗
            </a>
          )}
          {status!.review ? (
            <a href={status!.review.url} target="_blank" rel="noreferrer">
              In review: pull request #{status!.review.number} ↗
            </a>
          ) : (
            <button
              type="button"
              onClick={() => leave(() => void publish())}
              disabled={busy !== null}
            >
              {busy === "publish" ? publishingLabel : publishLabel}
            </button>
          )}
          <button
            type="button"
            className="danger"
            onClick={() => setAsking("discard")}
            disabled={busy !== null}
          >
            Discard draft
          </button>
        </div>
      )}

      <div className="wrap">
        <FileList
          api={api}
          base={base}
          listing={listing}
          selected={item?.path ?? null}
          changed={changedPaths}
          onOpen={(path) =>
            leave(() => {
              setMessage(null);
              setFindings([]);
              void openFile(path);
            })
          }
        />

        <main id="ed">
          {asking === "discard" && (
            <div className="ask" role="alert">
              <span>
                Discard your draft of {changed.length} {files}? This can&rsquo;t
                be undone.
              </span>
              <button
                type="button"
                className="danger"
                onClick={discard}
                disabled={busy !== null}
              >
                Discard it
              </button>
              <button type="button" onClick={() => setAsking(null)}>
                Keep it
              </button>
            </div>
          )}
          {leaving && (
            <div className="ask" role="alert">
              <span>
                You have unsaved changes to {open?.title || item?.path}.
              </span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={async () => {
                  setLeaving(null);
                  if (await save()) leaving();
                }}
              >
                Save and continue
              </button>
              <button
                type="button"
                className="danger"
                disabled={busy !== null}
                onClick={() => {
                  setLeaving(null);
                  leaving();
                }}
              >
                Discard changes
              </button>
              <button type="button" onClick={() => setLeaving(null)}>
                Keep editing
              </button>
            </div>
          )}

          {adding && listing ? (
            <Wizard
              key={base}
              api={api}
              base={base}
              production={production}
              listing={listing}
              onCancel={() => setAdding(false)}
              onCreated={(path) =>
                void during("create", async () => {
                  await reloadLists();
                  await openFile(path);
                })
              }
            />
          ) : !open || !item || !listing ? (
            <p className="empty">
              {listing
                ? "Choose something to edit."
                : // Whatever went wrong is below.
                  message?.ok !== false && "Loading…"}
            </p>
          ) : (
            <>
              <div className="path">
                {item.path}
                {item.fromDraft && <span className="chip">In your draft</span>}
                {canMove && (
                  <button
                    type="button"
                    onClick={() => leave(() => setAsking("address"))}
                    disabled={busy !== null}
                  >
                    Change address
                  </button>
                )}
                {typeof frontmatter?.path === "string" && (
                  <a
                    className="live"
                    href={site.origin + frontmatter.path}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View on the site ↗
                  </a>
                )}
              </div>

              {asking === "address" && (
                <AskName
                  question={`Change the end of ${frontmatter?.path ?? urlForContentPath(item.path)} to`}
                  initial={urlForContentPath(item.path)!.split("/").pop()!}
                  action={busy === "address" ? "Moving…" : "Move"}
                  busy={busy !== null}
                  onAnswer={(slug) => leave(() => void changeAddress(slug))}
                  onCancel={() => setAsking(null)}
                />
              )}

              {frontmatter ? (
                <>
                  <input
                    className="title"
                    aria-label="Title"
                    placeholder="Title"
                    value={open.title}
                    onChange={(e) =>
                      setOpen({ ...open, title: e.target.value })
                    }
                  />
                  <FrontmatterForm
                    key={open.version}
                    specs={classify(frontmatter)}
                    values={open.fields}
                    timezone={listing.timezone}
                    onChange={(key, value) =>
                      setOpen({
                        ...open,
                        fields: { ...open.fields, [key]: value },
                      })
                    }
                  />
                </>
              ) : (
                <p className="confignote">
                  <b>Site settings.</b> This file is JSON, which is strict about
                  its quotes, commas, and brackets. If something is out of
                  place, it won&rsquo;t save, and you&rsquo;ll see why.
                </p>
              )}

              {conflict && asking !== "branch" && (
                <div className="ask" role="alert">
                  <span>
                    <b>There is a newer version of this file.</b> Yours
                    isn&rsquo;t saved, and is still here.
                  </span>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => void openFile(item.path)}
                    disabled={busy !== null}
                  >
                    Discard mine and use the newer one
                  </button>
                  <button
                    type="button"
                    onClick={() => setAsking("branch")}
                    disabled={busy !== null}
                  >
                    Save mine to a new branch
                  </button>
                </div>
              )}
              {asking === "branch" && (
                <AskName
                  question="Call the new branch"
                  initial={`my-${item.path
                    .split("/")
                    .pop()!
                    .replace(/\.\w+$/, "")}`}
                  action={busy === "branch" ? "Saving…" : "Save"}
                  busy={busy !== null}
                  onAnswer={saveToNewBranch}
                  onCancel={() => setAsking(null)}
                />
              )}

              <div className="modebar">
                {frontmatter && (
                  <div className="tabs" role="group" aria-label="Edit as">
                    <button
                      type="button"
                      aria-pressed={open.mode === "rich"}
                      onClick={() => switchMode("rich")}
                    >
                      Rich text
                    </button>
                    <button
                      type="button"
                      aria-pressed={open.mode === "source"}
                      onClick={() => switchMode("source")}
                    >
                      Markdown
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="save"
                  disabled={busy !== null}
                  onClick={() => void save()}
                >
                  {busy === "save" ? "Saving…" : "Save draft"}
                </button>
              </div>

              <div className="pane">
                {open.mode === "rich" ? (
                  <Wysiwyg
                    key={open.version}
                    ref={editor}
                    initial={open.body}
                  />
                ) : (
                  <Suspense fallback={<p className="empty">Loading…</p>}>
                    <Raw
                      key={open.version}
                      ref={editor}
                      initial={open.body}
                      language={item.kind}
                    />
                  </Suspense>
                )}
              </div>
            </>
          )}

          {message && (
            <p
              className={message.ok ? "msg ok" : "msg err"}
              role={message.ok ? "status" : "alert"}
            >
              {message.text}
              {message.link && (
                <>
                  {" "}
                  <a href={message.link.href} target="_blank" rel="noreferrer">
                    {message.link.text} ↗
                  </a>
                </>
              )}
            </p>
          )}
          {findings.length > 0 && (
            <ul className="lint" aria-label="Problems to check">
              {findings.map((f, i) => (
                <li key={i} className={f.level}>
                  {f.line === null
                    ? "In the details"
                    : `Line ${f.line} of the Markdown`}
                  : {f.message}
                </li>
              ))}
            </ul>
          )}
        </main>
      </div>
    </>
  );
}
