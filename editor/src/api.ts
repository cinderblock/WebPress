/**
 * What the editor can do to a site: `/api/sites/<id>/<action>`.
 *
 * Reading is GET with a query, and everything that changes something is a POST
 * with JSON. Each person's edits collect on their own draft branch until they
 * publish or discard it.
 */

import { lintText, type StyleRule } from "webpress/lint";
import { checkLinks } from "./content/links";
import { readMeta, type ItemMeta } from "./content/meta";
import {
  EXAMPLE_PATHS,
  InvalidNewItem,
  planNewItem,
  planRename,
  type NewItemInput,
  type NewKind,
} from "./content/new-item";
import { moveRedirects, REDIRECTS_PATH } from "./content/redirects";
import { parseMarkdown, serializeMarkdown } from "./content/serialize";
import { fixStyle, inBody, type Finding } from "./content/style";
import { isSeriesPath, slugify } from "./content/urls";
import { HttpError } from "./errors";
import { draftBranch, parseDraftBranch, validBranchName } from "./git/branches";
import type { ChangedFile, Git } from "./git/github";
import { branchUrl } from "./preview-urls";
import type { Publisher } from "./publish";
import {
  fileKind,
  isEditable,
  parseSettings,
  SETTINGS_PATH,
  type EditorSettings,
} from "./settings";
import type { Identity } from "./signin";
import type { Site } from "./sites";

export interface Context {
  site: Site;
  who: Identity;
  git: Git;
  publisher: Publisher;
}

type Input = Record<string, unknown>;
type Action = (ctx: Context, input: Input) => Promise<unknown>;

const SITE_CONFIG = "content/config/site.json";
const NAVIGATION = "content/config/navigation.json";
const CATEGORIES = "content/config/event-categories.json";
const STYLE_RULES = "content/config/style-rules.json";

// ---- input ------------------------------------------------------------------

function text(input: Input, name: string): string {
  const value = input[name];
  if (typeof value !== "string" || !value)
    throw new HttpError(400, `The request needs "${name}".`);
  return value;
}

function branch(input: Input, name: string): string {
  const value = input[name];
  if (!validBranchName(value))
    throw new HttpError(
      400,
      "That branch name can't be used. Use letters, numbers, and hyphens, with no spaces.",
    );
  return value;
}

/** Turns a form's mistakes into a message for whoever filled it in. */
function plan<T>(make: () => T): T {
  try {
    return make();
  } catch (e) {
    if (e instanceof InvalidNewItem) throw new HttpError(400, e.message);
    throw e;
  }
}

// ---- the site's own files ---------------------------------------------------

/** Always from the production branch: see settings.ts. */
async function settingsOf({ git, site }: Context): Promise<EditorSettings> {
  const file = await git.readFile(SETTINGS_PATH, site.productionBranch);
  if (!file)
    throw new HttpError(
      500,
      `The site has no ${SETTINGS_PATH} on ${site.productionBranch}, so the editor doesn't know what it may change.`,
    );
  return parseSettings(file.text);
}

/** A path from the browser, once it's known to be one the site allows. */
async function editablePath(
  ctx: Context,
  input: Input,
  name: string,
): Promise<string> {
  const path = text(input, name);
  if (!isEditable(path, await settingsOf(ctx)))
    throw new HttpError(403, `The editor can't change ${path}.`);
  return path;
}

/** One of the site's settings files, or undefined if it has no such file. */
async function config<T>(
  { git }: Context,
  path: string,
  ref: string,
): Promise<T | undefined> {
  const file = await git.readFile(path, ref);
  if (!file) return undefined;
  try {
    return JSON.parse(file.text) as T;
  } catch (e) {
    throw new HttpError(500, `${path} is broken: ${(e as Error).message}`);
  }
}

interface SiteConfig {
  name: string;
  url: string;
  timezone: string;
}

async function siteConfig(ctx: Context, ref: string): Promise<SiteConfig> {
  const found = await config<SiteConfig>(ctx, SITE_CONFIG, ref);
  if (!found) throw new HttpError(500, `The site has no ${SITE_CONFIG}.`);
  return found;
}

/** An event category, as the site's own list describes it. */
export interface EventCategory {
  label: string;
  /** Help with choosing it. */
  note?: string;
  /** Kept for old events, and not offered for new ones. */
  retired?: boolean;
}

// ---- drafts -----------------------------------------------------------------

interface Draft {
  branch: string;
  exists: boolean;
  changed: ChangedFile[];
}

async function draftOf({ git, who }: Context, base: string): Promise<Draft> {
  const name = draftBranch(who.email, base);
  const exists = await git.exists(name);
  return {
    branch: name,
    exists,
    changed: exists ? await git.changedFiles(base, name) : [],
  };
}

/**
 * The person's draft branch, ready for a commit.
 *
 * An older draft first takes in what has been published since. Otherwise its
 * preview would show the rest of the site as it was, and saving a file someone
 * else had changed would undo their work.
 */
async function openDraft({ git, who }: Context, base: string): Promise<string> {
  const name = draftBranch(who.email, base);
  if (!(await git.exists(name))) await git.ensureBranch(name, base);
  else if (!(await git.merge(name, base)))
    console.warn(`${name} conflicts with ${base}; saving to it as it is`);
  return name;
}

/** `files` on the base branch, with the draft's additions and removals. */
export function withDraft(files: string[], changed: ChangedFile[]): string[] {
  const out = new Set(files);
  for (const f of changed) {
    if (f.from) out.delete(f.from);
    if (f.status === "removed") out.delete(f.path);
    else out.add(f.path);
  }
  return [...out].sort();
}

// ---- checks on a saved file -------------------------------------------------

/** Addresses that files give themselves, where the filename says otherwise. */
async function ownAddresses(ctx: Context, ref: string, files: string[]) {
  const dirs = new Set(
    files
      .filter((f) => /^content\/(?:pages|posts|events)\/.*\.md$/.test(f))
      .map((f) => f.slice(0, f.lastIndexOf("/"))),
  );
  const texts = await ctx.git.readFolders(ref, [...dirs]);
  return [...texts.values()].flatMap((t) => readMeta(t).url ?? []);
}

async function linkFindings(ctx: Context, ref: string, saved: string) {
  const [files, settings, site, rules] = await Promise.all([
    ctx.git.listFiles(ref),
    settingsOf(ctx),
    siteConfig(ctx, ref),
    ctx.git.readFile(REDIRECTS_PATH, ref),
  ]);
  const host = new URL(site.url).hostname.replace(/^www\./, "");
  const addresses = {
    files,
    routes: settings.routes,
    redirects: rules?.text ?? "",
    hosts: [host, `www.${host}`],
  };
  const suspects = checkLinks(saved, addresses);
  if (!suspects.length) return [];
  // Filenames nearly always give the address. Read the files only when one of
  // them might explain a link that looks dead.
  return checkLinks(saved, addresses, await ownAddresses(ctx, ref, files));
}

// ---- actions ----------------------------------------------------------------

const reads: Record<string, Action> = {
  branches: async ({ git }) => ({ branches: await git.listBranches() }),

  /** Slower than `branches`, so it's only for the list of branches. */
  "branch-info": async ({ git, site, who }) => {
    const details = await git.branchDetails(site.productionBranch);
    return {
      branches: details.map((b) => {
        const draft = parseDraftBranch(b.name);
        // The draft's name has its base's slug. Find the branch itself.
        const base =
          draft &&
          (details.find(
            (d) => !parseDraftBranch(d.name) && slugify(d.name) === draft.base,
          )?.name ??
            draft.base);
        return {
          ...b,
          previewUrl: branchUrl(site, b.name),
          isProduction: b.name === site.productionBranch,
          draft: draft && {
            who: draft.who,
            base,
            mine: b.name === draftBranch(who.email, draft.base),
          },
        };
      }),
    };
  },

  /** The site's files, and what the editor needs to arrange and add to them. */
  list: async (ctx, input) => {
    const base = branch(input, "base");
    const [files, draft, settings, site, nav, categories] = await Promise.all([
      ctx.git.listFiles(base),
      draftOf(ctx, base),
      settingsOf(ctx),
      siteConfig(ctx, base),
      config<unknown>(ctx, NAVIGATION, base),
      config<EventCategory[]>(ctx, CATEGORIES, base),
    ]);
    return {
      items: withDraft(files, draft.changed).filter((p) =>
        isEditable(p, settings),
      ),
      name: site.name,
      timezone: site.timezone,
      nav: nav ?? [],
      categories: categories ?? [],
      kinds: (Object.keys(EXAMPLE_PATHS) as NewKind[]).filter((kind) =>
        isEditable(EXAMPLE_PATHS[kind], settings),
      ),
    };
  },

  item: async (ctx, input) => {
    const base = branch(input, "base");
    const path = await editablePath(ctx, input, "path");
    const draft = await draftOf(ctx, base);
    const fromDraft = draft.changed.some((f) => f.path === path);
    const file = await ctx.git.readFile(path, fromDraft ? draft.branch : base);
    if (!file) throw new HttpError(404, `There is no ${path} on ${base}.`);
    const common = { path, fromDraft, sha: file.sha };
    // Settings are data. As Markdown, their brackets and URLs would be rewritten.
    return fileKind(path) === "json"
      ? { ...common, kind: "json", text: file.text }
      : { ...common, kind: "markdown", ...parseMarkdown(file.text) };
  },

  /** Titles, addresses, and dates for one folder's files. */
  meta: async (ctx, input) => {
    const base = branch(input, "base");
    const dir = text(input, "dir");
    const [settings, draft] = await Promise.all([
      settingsOf(ctx),
      draftOf(ctx, base),
    ]);
    const inDir = draft.changed.filter(
      (f) => f.path.slice(0, f.path.lastIndexOf("/")) === dir,
    );
    const [published, drafted] = await Promise.all([
      ctx.git.readFolders(base, [dir]),
      inDir.length ? ctx.git.readFolders(draft.branch, [dir]) : new Map(),
    ]);
    const texts = new Map(published);
    for (const { path } of inDir)
      if (drafted.has(path)) texts.set(path, drafted.get(path));

    const meta: Record<string, ItemMeta> = {};
    for (const [path, content] of texts)
      if (fileKind(path) === "markdown" && isEditable(path, settings))
        meta[path] = readMeta(content);
    return { meta };
  },

  /** What this person has drafted. */
  status: async (ctx, input) => {
    const base = branch(input, "base");
    const draft = await draftOf(ctx, base);
    return {
      draft: draft.branch,
      changed: draft.changed,
      review: draft.changed.length
        ? await ctx.publisher.review(ctx.git, draft.branch, base)
        : null,
      previewUrl: draft.exists ? branchUrl(ctx.site, draft.branch) : null,
    };
  },
};

const writes: Record<string, Action> = {
  save: async (ctx, input) => {
    const base = branch(input, "base");
    const expectedSha = text(input, "sha");
    const path = await editablePath(ctx, input, "path");
    const warnings: string[] = [];
    let saved: string;
    let fixed = 0;
    let rules: StyleRule[] = [];

    if (fileKind(path) === "json") {
      // Byte for byte. The style rules are themselves in one of these files, so
      // "fixing" it would rewrite what they look for.
      saved = text(input, "text");
      try {
        JSON.parse(saved);
      } catch (e) {
        throw new HttpError(
          400,
          `Not saved: this file isn't valid JSON. ${(e as Error).message}`,
        );
      }
    } else {
      const { frontmatter, body } = input;
      if (typeof frontmatter !== "object" || !frontmatter)
        throw new HttpError(400, `The request needs "frontmatter".`);
      if (typeof body !== "string")
        throw new HttpError(400, `The request needs "body".`);
      saved = serializeMarkdown(frontmatter as Record<string, unknown>, body);
      try {
        rules = (await config<StyleRule[]>(ctx, STYLE_RULES, base)) ?? [];
        ({ text: saved, fixed } = fixStyle(saved, rules));
      } catch (e) {
        console.error(e);
        warnings.push("The site's style rules couldn't be applied.");
      }
    }

    const draft = await openDraft(ctx, base);
    const { sha } = await ctx.git.commitFile({
      branch: draft,
      path,
      text: saved,
      message: `Edit ${path}`,
      author: ctx.who,
      expectedSha,
    });

    let findings: Finding[] = [];
    if (fileKind(path) === "markdown") {
      const found = lintText(saved, rules);
      try {
        found.push(...(await linkFindings(ctx, draft, saved)));
      } catch (e) {
        console.error(e);
        warnings.push("The links in it couldn't be checked.");
      }
      findings = inBody(saved, found);
    }
    return {
      branch: draft,
      sha,
      previewUrl: branchUrl(ctx.site, draft),
      findings,
      fixed,
      warnings,
    };
  },

  create: async (ctx, input) => {
    const base = branch(input, "base");
    const { timezone } = await siteConfig(ctx, base);
    const wanted = input as unknown as NewItemInput;
    const planned = plan(() =>
      planNewItem({ ...wanted, title: text(input, "title") }, { timezone }),
    );
    if (!isEditable(planned.path, await settingsOf(ctx)))
      throw new HttpError(403, `The editor can't create ${planned.path}.`);

    const isEvent = wanted.kind === "event" || wanted.kind === "series";
    const allowed =
      isEvent && (await config<EventCategory[]>(ctx, CATEGORIES, base));
    if (allowed) {
      const labels = new Set(allowed.map((c) => c.label));
      const strange = (wanted.categories ?? []).filter((c) => !labels.has(c));
      if (strange.length)
        throw new HttpError(
          400,
          `The site has no category called ${strange.join(", ")}.`,
        );
    }

    await mustBeFree(ctx, planned.path, base);
    const draft = await openDraft(ctx, base);
    await ctx.git.commitFile({
      branch: draft,
      path: planned.path,
      text: serializeMarkdown(planned.frontmatter, planned.body),
      message: `Add ${planned.path}`,
      author: ctx.who,
      expectedSha: null,
    });
    return { path: planned.path, url: planned.url };
  },

  /** Change an item's address, and redirect the old one if anyone knew it. */
  rename: async (ctx, input) => {
    const base = branch(input, "base");
    const from = await editablePath(ctx, input, "from");
    const planned = plan(() => planRename(from, text(input, "slug")));
    if (!isEditable(planned.path, await settingsOf(ctx)))
      throw new HttpError(403, `The editor can't create ${planned.path}.`);

    await mustBeFree(ctx, planned.path, base);
    const draft = await openDraft(ctx, base);
    const [file, live, rules] = await Promise.all([
      ctx.git.readFile(from, draft),
      ctx.git.readFile(from, ctx.site.productionBranch),
      ctx.git.readFile(REDIRECTS_PATH, draft),
    ]);
    if (!file) throw new HttpError(404, `There is no ${from} on ${base}.`);

    const { frontmatter, body } = parseMarkdown(file.text);
    const fromUrl = trimSlash(frontmatter.path);
    const published = Boolean(
      live && parseMarkdown(live.text).frontmatter.draft !== true,
    );
    const oldRules = rules?.text ?? "";
    const newRules = fromUrl
      ? moveRedirects(oldRules, fromUrl, planned.url, {
          published,
          below: isSeriesPath(from),
        })
      : oldRules;

    await ctx.git.commitFiles({
      branch: draft,
      message: `Rename ${from} to ${planned.path}`,
      author: ctx.who,
      changes: [
        {
          path: planned.path,
          text: serializeMarkdown(
            { ...frontmatter, slug: planned.slug, path: planned.url },
            body,
          ),
        },
        { path: from, text: null },
        ...(newRules === oldRules
          ? []
          : [{ path: REDIRECTS_PATH, text: newRules }]),
      ],
    });
    return {
      path: planned.path,
      url: planned.url,
      fromUrl,
      redirected: published && fromUrl !== "",
    };
  },

  /** A new branch to edit against, such as for a redesign. */
  branch: async ({ git }, input) => {
    const name = branch(input, "name");
    if (name.startsWith("draft/"))
      throw new HttpError(400, "Names starting with draft/ are for drafts.");
    await git.createBranch(name, branch(input, "from"));
    return { branch: name };
  },

  publish: async (ctx, input) => {
    const base = branch(input, "base");
    const draft = await draftOf(ctx, base);
    if (!draft.changed.length)
      throw new HttpError(
        400,
        "There is nothing in your draft yet. Save something first.",
      );
    const open = await ctx.publisher.review(ctx.git, draft.branch, base);
    if (open) return { review: open };
    return {
      review: await ctx.publisher.publish({
        git: ctx.git,
        draft: draft.branch,
        base,
        who: ctx.who,
        changed: draft.changed,
        previewUrl: branchUrl(ctx.site, draft.branch),
      }),
    };
  },

  discard: async ({ git, who }, input) => {
    await git.deleteBranch(draftBranch(who.email, branch(input, "base")));
    return {};
  },
};

/** Older files write "/about/" for /about. */
const trimSlash = (path: unknown) =>
  typeof path === "string" ? path.replace(/\/+$/, "") : "";

async function mustBeFree({ git, who }: Context, path: string, base: string) {
  for (const ref of [base, draftBranch(who.email, base)])
    if (await git.readFile(path, ref))
      throw new HttpError(
        409,
        "Something already has that address. Choose a different one.",
      );
}

/** Answer `/api/sites/<id>/<action>`. */
export async function handleSite(
  ctx: Context,
  action: string,
  request: Request,
): Promise<unknown> {
  const isRead = request.method === "GET";
  const actions = isRead ? reads : writes;
  if (
    !Object.hasOwn(actions, action) ||
    !["GET", "POST"].includes(request.method)
  )
    throw new HttpError(404, "Not found.");
  if (isRead)
    return actions[action](
      ctx,
      Object.fromEntries(new URL(request.url).searchParams),
    );

  // Another site's page can make a signed-in browser send a form here, but not
  // JSON: for that the browser asks this server first, and gets no permission.
  const type = request.headers.get("content-type") ?? "";
  if (type.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new HttpError(415, "Send JSON.");
  const input: unknown = await request.json().catch(() => null);
  if (typeof input !== "object" || !input || Array.isArray(input))
    throw new HttpError(400, "Send a JSON object.");
  return actions[action](ctx, input as Input);
}
