/**
 * Reading and committing to one GitHub repository, as a GitHub App.
 *
 * The App signs a JWT with its private key and trades it for a token that lasts
 * an hour and works on this one repository. The key must be PKCS#8 ("BEGIN
 * PRIVATE KEY"). GitHub hands out PKCS#1, and `bun run setup:editor` converts it.
 */

import { HttpError } from "../errors";
import type { Identity } from "../signin";
import type { Site } from "../sites";

export interface AppEnv {
  GH_APP_ID?: string;
  /** Secret. */
  GH_PRIVATE_KEY?: string;
}

/** Names of the variables the GitHub App is missing. */
export const missingAppVars = (env: AppEnv): string[] =>
  (["GH_APP_ID", "GH_PRIVATE_KEY"] as const).filter((name) => !env[name]);

/** The file changed under the editor between opening it and saving. */
export class ConflictError extends HttpError {
  constructor() {
    super(
      409,
      "This file has changed since you opened it, perhaps in another tab.",
      { conflict: true },
    );
  }
}

class GitHubError extends Error {
  constructor(
    readonly status: number,
    what: string,
    body: string,
  ) {
    super(`GitHub ${what}: ${status} ${body}`);
  }
}

const hasStatus = (e: unknown, ...statuses: number[]) =>
  e instanceof GitHubError && statuses.includes(e.status);

/** `undefined` for something that isn't there. Other failures still throw. */
async function ifFound<T>(request: Promise<T>): Promise<T | undefined> {
  try {
    return await request;
  } catch (e) {
    if (hasStatus(e, 404)) return undefined;
    throw e;
  }
}

/** A pull request, as the list of branches shows it. */
export interface BranchPull {
  number: number;
  url: string;
  title: string;
  state: string;
  isDraft: boolean;
}

export interface BranchDetail {
  name: string;
  commit: {
    subject: string;
    committedDate: string;
    author: string;
  } | null;
  /** Commits this branch has that the compared branch doesn't. */
  ahead: number;
  /** Commits the compared branch has that this one doesn't. */
  behind: number;
  pull: BranchPull | null;
}

export interface ChangedFile {
  path: string;
  status: string;
  /** Where a renamed file was. */
  from?: string;
}

export interface FileText {
  /** The blob's sha, to tell whether the file has changed since. */
  sha: string;
  text: string;
}

export type Git = ReturnType<typeof createGitHub>;

const API = "https://api.github.com";
const HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "webpress-editor",
  "X-GitHub-Api-Version": "2022-11-28",
};

// ---- encoding ---------------------------------------------------------------

const binary = (bytes: Uint8Array) => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return bin;
};
const base64 = (text: string) => btoa(binary(new TextEncoder().encode(text)));
const base64url = (data: string | ArrayBuffer) =>
  (typeof data === "string" ? base64(data) : btoa(binary(new Uint8Array(data))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const bytesOf = (b64: string) =>
  Uint8Array.from(atob(b64.replace(/\s+/g, "")), (ch) => ch.charCodeAt(0));

/** Encodes a path or branch name, keeping its slashes. */
const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

// ---- the App's token --------------------------------------------------------

async function appJwt(env: AppEnv): Promise<string> {
  const missing = missingAppVars(env);
  if (missing.length)
    throw new HttpError(503, `The editor needs ${missing.join(", ")} set.`);
  const pem = env.GH_PRIVATE_KEY!;
  if (pem.includes("BEGIN RSA PRIVATE KEY"))
    throw new HttpError(
      503,
      "GH_PRIVATE_KEY must be PKCS#8. The editor's README has the command that converts it.",
    );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    bytesOf(pem.replace(/-----(BEGIN|END)[^-]+-----/g, "")),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const now = Math.floor(Date.now() / 1000);
  const input = [
    { alg: "RS256", typ: "JWT" },
    { iat: now - 60, exp: now + 540, iss: env.GH_APP_ID },
  ]
    .map((part) => base64url(JSON.stringify(part)))
    .join(".");
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(input),
  );
  return `${input}.${base64url(signature)}`;
}

const tokens = new Map<string, { token: string; until: number }>();

/** A token for `site`'s repository and no other the App is installed on. */
async function siteToken(env: AppEnv, site: Site): Promise<string> {
  const cached = tokens.get(site.repo);
  if (cached && Date.now() < cached.until) return cached.token;

  const res = await fetch(
    `${API}/app/installations/${encodeURIComponent(site.installationId)}/access_tokens`,
    {
      method: "POST",
      headers: { ...HEADERS, Authorization: `Bearer ${await appJwt(env)}` },
      body: JSON.stringify({
        repositories: [site.repo.split("/")[1]],
        permissions: { contents: "write", pull_requests: "write" },
      }),
    },
  );
  if (!res.ok) {
    console.error(`GitHub App token: ${res.status} ${await res.text()}`);
    throw new HttpError(
      502,
      res.status === 422
        ? "The GitHub App can't write to this site's repository. Install it there, with read and write access to Contents and Pull requests."
        : "GitHub didn't accept the editor's GitHub App. Check its App ID, installation ID, and private key.",
    );
  }
  const { token, expires_at } = (await res.json()) as {
    token: string;
    expires_at: string;
  };
  tokens.set(site.repo, {
    token,
    until: Date.parse(expires_at) - 5 * 60 * 1000,
  });
  return token;
}

// ---- the repository ---------------------------------------------------------

const BRANCHES_QUERY = `
  query ($owner: String!, $repo: String!, $head: String!, $after: String) {
    repository(owner: $owner, name: $repo) {
      refs(refPrefix: "refs/heads/", first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          name
          target {
            ... on Commit {
              messageHeadline
              committedDate
              author { name user { login } }
              associatedPullRequests(
                first: 5
                orderBy: { field: UPDATED_AT, direction: DESC }
              ) {
                nodes { number url title state isDraft headRefName }
              }
            }
          }
          compare(headRef: $head) { aheadBy behindBy }
        }
      }
    }
  }
`;

interface BranchesPage {
  repository: {
    refs: {
      pageInfo: { hasNextPage: boolean; endCursor: string };
      nodes: {
        name: string;
        target: {
          messageHeadline?: string;
          committedDate?: string;
          author?: { name?: string; user?: { login: string } | null };
          associatedPullRequests?: {
            nodes: (BranchPull & { headRefName: string })[];
          };
        } | null;
        compare: { aheadBy: number; behindBy: number } | null;
      }[];
    };
  };
}

interface Folder {
  entries?: {
    name: string;
    type: string;
    object?: { text?: string | null };
  }[];
}

/** One request for several folders: a query with a numbered part for each. */
const foldersQuery = (count: number) => {
  const each = (part: (i: number) => string) =>
    Array.from({ length: count }, (_, i) => part(i)).join(" ");
  return `
    query ($owner: String!, $repo: String!, ${each((i) => `$e${i}: String!`)}) {
      repository(owner: $owner, name: $repo) {
        ${each(
          (i) => `f${i}: object(expression: $e${i}) {
            ... on Tree {
              entries { name type object { ... on Blob { text } } }
            }
          }`,
        )}
      }
    }
  `;
};
const FOLDERS_PER_REQUEST = 10;

export function createGitHub(env: AppEnv, site: Site) {
  const [owner, repo] = site.repo.split("/");
  const root = `/repos/${owner}/${repo}`;

  async function request(path: string, init?: RequestInit) {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        ...HEADERS,
        Authorization: `Bearer ${await siteToken(env, site)}`,
      },
    });
    if (!res.ok)
      throw new GitHubError(
        res.status,
        `${init?.method ?? "GET"} ${path}`,
        await res.text(),
      );
    return res;
  }

  const get = async <T>(path: string) =>
    (await (await request(root + path)).json()) as T;
  const send = async <T>(method: string, path: string, body: unknown) =>
    (await (
      await request(root + path, { method, body: JSON.stringify(body) })
    ).json()) as T;

  async function graphql<T>(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const res = await request("/graphql", {
      method: "POST",
      body: JSON.stringify({ query, variables: { owner, repo, ...variables } }),
    });
    const { data, errors } = (await res.json()) as {
      data: T;
      errors?: { message: string }[];
    };
    if (errors?.length) throw new Error(`GitHub: ${errors[0].message}`);
    return data;
  }

  /** The commit a branch is at, or undefined if there's no such branch. */
  const head = async (branch: string) =>
    (
      await ifFound(
        get<{ object: { sha: string } }>(`/git/ref/heads/${encPath(branch)}`),
      )
    )?.object.sha;

  async function mustHead(branch: string): Promise<string> {
    const sha = await head(branch);
    if (!sha) throw new HttpError(404, `There is no branch called ${branch}.`);
    return sha;
  }

  /** A file at `ref`, or undefined if it isn't there. */
  async function readFile(
    path: string,
    ref: string,
  ): Promise<FileText | undefined> {
    const file = await ifFound(
      get<{ content?: string; encoding?: string; sha: string }>(
        `/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`,
      ),
    );
    if (!file) return undefined;
    // GitHub sends files over 1 MB without their content.
    if (file.encoding !== "base64" || file.content === undefined)
      throw new HttpError(413, `${path} is too large to edit here.`);
    return {
      sha: file.sha,
      text: new TextDecoder().decode(bytesOf(file.content)),
    };
  }

  return {
    readFile,

    exists: async (branch: string) => (await head(branch)) !== undefined,

    async listBranches(): Promise<string[]> {
      const names: string[] = [];
      for (let page = 1; ; page++) {
        const found = await get<{ name: string }[]>(
          `/branches?per_page=100&page=${page}`,
        );
        names.push(...found.map((b) => b.name));
        if (found.length < 100) return names;
      }
    },

    /** Every branch, with what someone needs to tell them apart. */
    async branchDetails(compareTo: string): Promise<BranchDetail[]> {
      const out: BranchDetail[] = [];
      let after: string | null = null;
      do {
        const page: BranchesPage = await graphql<BranchesPage>(BRANCHES_QUERY, {
          head: compareTo,
          after,
        });
        const { nodes, pageInfo } = page.repository.refs;
        for (const { name, target, compare } of nodes) {
          const pulls = (target?.associatedPullRequests?.nodes ?? []).filter(
            (p) => p.headRefName === name,
          );
          const pull = pulls.find((p) => p.state === "OPEN") ?? pulls[0];
          out.push({
            name,
            commit: target?.committedDate
              ? {
                  subject: target.messageHeadline ?? "",
                  committedDate: target.committedDate,
                  author:
                    target.author?.user?.login || target.author?.name || "",
                }
              : null,
            // `compare` counts from this branch's side: its "ahead" is how far
            // the other branch has moved past this one.
            ahead: compare?.behindBy ?? 0,
            behind: compare?.aheadBy ?? 0,
            pull: pull
              ? {
                  number: pull.number,
                  url: pull.url,
                  title: pull.title,
                  state: pull.state,
                  isDraft: pull.isDraft,
                }
              : null,
          });
        }
        after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
      } while (after);
      return out;
    },

    /** Every file in the repository at `branch`. */
    async listFiles(branch: string): Promise<string[]> {
      const { tree, truncated } = await get<{
        tree: { path: string; type: string }[];
        truncated: boolean;
      }>(`/git/trees/${await mustHead(branch)}?recursive=1`);
      if (truncated)
        throw new HttpError(
          500,
          "This site's repository has too many files for GitHub to list.",
        );
      return tree.filter((n) => n.type === "blob").map((n) => n.path);
    },

    /** The text of every file directly in each of these folders, by path. */
    async readFolders(
      ref: string,
      dirs: string[],
    ): Promise<Map<string, string>> {
      const out = new Map<string, string>();
      for (let at = 0; at < dirs.length; at += FOLDERS_PER_REQUEST) {
        const some = dirs.slice(at, at + FOLDERS_PER_REQUEST);
        const { repository } = await graphql<{
          repository: Record<string, Folder | null>;
        }>(
          foldersQuery(some.length),
          Object.fromEntries(some.map((dir, i) => [`e${i}`, `${ref}:${dir}`])),
        );
        some.forEach((dir, i) => {
          for (const e of repository[`f${i}`]?.entries ?? [])
            if (e.type === "blob" && e.object?.text)
              out.set(`${dir}/${e.name}`, e.object.text);
        });
      }
      return out;
    },

    /** Create `branch` from `from`, unless it's already there. */
    async ensureBranch(branch: string, from: string): Promise<void> {
      if (await head(branch)) return;
      await send("POST", "/git/refs", {
        ref: `refs/heads/${branch}`,
        sha: await mustHead(from),
      });
    },

    /** Merge `from` into `branch`. False if they conflict. */
    async merge(branch: string, from: string): Promise<boolean> {
      try {
        await request(`${root}/merges`, {
          method: "POST",
          body: JSON.stringify({ base: branch, head: from }),
        });
        return true;
      } catch (e) {
        if (hasStatus(e, 409)) return false;
        throw e;
      }
    },

    /**
     * Move `branch` up to where `to` is. False if `branch` has something `to`
     * doesn't.
     */
    async moveUp(branch: string, to: string): Promise<boolean> {
      try {
        await send("PATCH", `/git/refs/heads/${encPath(branch)}`, {
          sha: await mustHead(to),
          force: false,
        });
        return true;
      } catch (e) {
        // A branch with protection rules answers 422 too.
        if (hasStatus(e, 422) && /fast forward/i.test((e as Error).message))
          return false;
        throw e;
      }
    },

    async createBranch(branch: string, from: string): Promise<void> {
      const sha = await mustHead(from);
      try {
        await send("POST", "/git/refs", { ref: `refs/heads/${branch}`, sha });
      } catch (e) {
        if (!hasStatus(e, 422)) throw e;
        // Either it exists or another name is in its way ("a" blocks "a/b").
        throw new HttpError(
          409,
          `A branch can't be called ${branch}: that name is taken, or overlaps with another branch.`,
        );
      }
    },

    async deleteBranch(branch: string): Promise<void> {
      await ifFound(
        request(`${root}/git/refs/heads/${encPath(branch)}`, {
          method: "DELETE",
        }),
      );
    },

    /** Files `branch` has changed since it left `base`. */
    async changedFiles(base: string, branch: string): Promise<ChangedFile[]> {
      const { files = [] } = await get<{
        files?: {
          filename: string;
          status: string;
          previous_filename?: string;
        }[];
      }>(
        `/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}`,
      );
      return files.map((f) => ({
        path: f.filename,
        status: f.status,
        ...(f.previous_filename ? { from: f.previous_filename } : {}),
      }));
    },

    /** The open pull request from `branch` into `base`, if there is one. */
    async findPull(
      branch: string,
      base: string,
    ): Promise<{ number: number; url: string } | null> {
      const [pull] = await get<{ number: number; html_url: string }[]>(
        `/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&base=${encodeURIComponent(base)}`,
      );
      return pull ? { number: pull.number, url: pull.html_url } : null;
    },

    async createPull(args: {
      head: string;
      base: string;
      title: string;
      body: string;
    }): Promise<{ number: number; url: string }> {
      const pull = await send<{ number: number; html_url: string }>(
        "POST",
        "/pulls",
        args,
      );
      return { number: pull.number, url: pull.html_url };
    },

    /**
     * Commit one file, as `author`.
     *
     * @param expectedSha The file as the person last saw it, or null if there
     *   was none. If it has changed since, this throws a ConflictError instead
     *   of overwriting the newer version.
     */
    async commitFile(args: {
      branch: string;
      path: string;
      text: string;
      message: string;
      author: Identity;
      expectedSha: string | null;
    }): Promise<{ sha: string }> {
      const now = await readSha(args.path, args.branch);
      if (now !== (args.expectedSha ?? undefined)) throw new ConflictError();
      try {
        const { content } = await send<{ content: { sha: string } }>(
          "PUT",
          `/contents/${encPath(args.path)}`,
          {
            message: args.message,
            content: base64(args.text),
            branch: args.branch,
            sha: now,
            author: { name: args.author.name, email: args.author.email },
          },
        );
        return { sha: content.sha };
      } catch (e) {
        // Someone else's save landed since the check above.
        if (hasStatus(e, 409)) throw new ConflictError();
        throw e;
      }
    },

    /**
     * Commit changes to several files together, so a rename can't stop half way
     * with the page at two addresses or none. `text: null` deletes a file.
     */
    async commitFiles(args: {
      branch: string;
      message: string;
      author: Identity;
      changes: { path: string; text: string | null }[];
    }): Promise<void> {
      const parent = await mustHead(args.branch);
      const { tree: base } = await get<{ tree: { sha: string } }>(
        `/git/commits/${parent}`,
      );
      const tree = await send<{ sha: string }>("POST", "/git/trees", {
        base_tree: base.sha,
        tree: args.changes.map((c) => ({
          path: c.path,
          mode: "100644",
          type: "blob",
          // A null sha removes the file.
          ...(c.text === null ? { sha: null } : { content: c.text }),
        })),
      });
      const commit = await send<{ sha: string }>("POST", "/git/commits", {
        message: args.message,
        tree: tree.sha,
        parents: [parent],
        author: { name: args.author.name, email: args.author.email },
      });
      try {
        await send("PATCH", `/git/refs/heads/${encPath(args.branch)}`, {
          sha: commit.sha,
        });
      } catch (e) {
        // Not a fast-forward: another save landed in between.
        if (hasStatus(e, 422)) throw new ConflictError();
        throw e;
      }
    },
  };

  async function readSha(
    path: string,
    ref: string,
  ): Promise<string | undefined> {
    return (
      await ifFound(
        get<{ sha: string }>(
          `/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`,
        ),
      )
    )?.sha;
  }
}
