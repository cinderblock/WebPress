/** The browser's side of the Worker's API (src/worker.ts and src/api.ts). */

import type { EventCategory } from "../src/api";
import type { ItemMeta } from "../src/content/meta";
import type { NewItemInput, NewKind } from "../src/content/new-item";
import type { Finding } from "../src/content/style";
import type { BranchDetail, ChangedFile } from "../src/git/github";
import type { Review } from "../src/publish";
import type { SignIn } from "../src/signin";
import type { Site } from "../src/sites";

export type { ChangedFile, EventCategory, Finding, ItemMeta, NewItemInput };

export interface SiteInfo {
  id: string;
  /** Where the live site is served, with no trailing slash. */
  origin: string;
  productionBranch: string;
  /** Whether publishing asks for a review, or goes straight to the live site. */
  publish: Site["publish"];
}

export interface Me {
  email: string;
  name: string;
  signIn: SignIn["kind"];
  /** Why anyone at all can use this editor, or null when they can't. */
  unprotected: string | null;
  sites: SiteInfo[];
}

/** An entry in the site's menu (content/config/navigation.json). */
export interface NavItem {
  label: string;
  to?: string;
  children?: NavItem[];
}

export interface Listing {
  /** Paths of the files that can be edited. */
  items: string[];
  name: string;
  timezone: string;
  nav: NavItem[];
  categories: EventCategory[];
  /** What can be added: the site may have no posts or events. */
  kinds: NewKind[];
}

/** An open file. Settings files are edited as text, and never as Markdown. */
export type Item = { path: string; fromDraft: boolean; sha: string } & (
  | { kind: "markdown"; frontmatter: Record<string, unknown>; body: string }
  | { kind: "json"; text: string }
);

export type Content =
  | { frontmatter: Record<string, unknown>; body: string }
  | { text: string };

export interface SaveResult {
  sha: string;
  previewUrl: string;
  findings: Finding[];
  /** How many style problems were put right on the way. */
  fixed: number;
  warnings: string[];
}

export interface BranchInfo extends BranchDetail {
  previewUrl: string;
  isProduction: boolean;
  draft: { who: string; base: string; mine: boolean } | null;
}

export interface Status {
  draft: string;
  changed: ChangedFile[];
  review: Review | null;
  previewUrl: string | null;
}

/** The file changed since it was opened, so it wasn't saved. */
export class SaveConflict extends Error {}

/** Nobody is signed in, and this page is where to do it. */
export class SignedOut extends Error {}

let onSignedOut = () => {};
/** Hear about any request that fails because the session has ended. */
export function whenSignedOut(then: () => void) {
  onSignedOut = then;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  // Once a sign-in runs out, Cloudflare Access answers with its sign-in page on
  // another domain, which shows up here as a failed request or as HTML.
  let response: Response;
  let data: { error?: string; conflict?: boolean; signIn?: "passkey" };
  try {
    response = await fetch(url, init);
    data = await response.json();
  } catch {
    throw new Error(
      "The editor's server didn't answer. If you've been away a while, copy anything you haven't saved, then reload the page to sign in again.",
    );
  }
  if (response.ok) return data as T;
  const message = data.error ?? `The server answered ${response.status}.`;
  if (data.signIn) {
    onSignedOut();
    throw new SignedOut(message);
  }
  throw data.conflict ? new SaveConflict(message) : new Error(message);
}

const send = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const getMe = () => request<Me>("/api/me");

/** Who a sign-in link is for. Throws if it can't be used. */
export const getInvite = (token: string) =>
  request<{ name: string }>("/api/invite", send({ token }));

/** Everything that can be done to one site. */
export function siteApi(id: string) {
  const root = `/api/sites/${encodeURIComponent(id)}`;
  const get = <T>(action: string, query: Record<string, string> = {}) =>
    request<T>(`${root}/${action}?${new URLSearchParams(query)}`);
  const post = <T>(action: string, body: unknown) =>
    request<T>(`${root}/${action}`, send(body));

  return {
    branches: () => get<{ branches: string[] }>("branches"),
    branchInfo: () => get<{ branches: BranchInfo[] }>("branch-info"),
    list: (base: string) => get<Listing>("list", { base }),
    item: (base: string, path: string) => get<Item>("item", { base, path }),
    meta: (base: string, dir: string) =>
      get<{ meta: Record<string, ItemMeta> }>("meta", { base, dir }),
    status: (base: string) => get<Status>("status", { base }),
    save: (args: { base: string; path: string; sha: string } & Content) =>
      post<SaveResult>("save", args),
    create: (args: { base: string } & NewItemInput) =>
      post<{ path: string; url: string }>("create", args),
    rename: (args: { base: string; from: string; slug: string }) =>
      post<{
        path: string;
        url: string;
        fromUrl: string;
        redirected: boolean;
      }>("rename", args),
    createBranch: (name: string, from: string) =>
      post<{ branch: string }>("branch", { name, from }),
    publish: (base: string) =>
      post<{ review: Review | null }>("publish", { base }),
    discard: (base: string) => post<object>("discard", { base }),
  };
}

export type SiteApi = ReturnType<typeof siteApi>;
