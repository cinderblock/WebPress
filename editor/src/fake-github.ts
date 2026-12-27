/**
 * A stand-in for the parts of GitHub's API that the editor uses, holding one
 * repository in memory. For tests.
 */

import { createHash, generateKeyPairSync } from "node:crypto";

type Files = Record<string, string>;
interface Commit {
  parents: string[];
  files: Files;
  message: string;
  author?: { name: string; email: string };
}

const hash = (text: string) => createHash("sha1").update(text).digest("hex");
const base64 = (text: string) => Buffer.from(text).toString("base64");

/** A key for the App to sign with. GitHub's side isn't checked here. */
export const PRIVATE_KEY = generateKeyPairSync("rsa", {
  modulusLength: 2048,
}).privateKey.export({ type: "pkcs8", format: "pem" }) as string;

export class FakeGitHub {
  commits = new Map<string, Commit>();
  branches = new Map<string, string>();
  trees = new Map<string, Files>();
  pulls: { number: number; head: string; base: string; body: string }[] = [];
  /** Bodies of the requests for a token. */
  tokenRequests: unknown[] = [];

  constructor(files: Files, branch = "master") {
    this.branches.set(branch, this.commit([], files, "Start"));
  }

  commit(
    parents: string[],
    files: Files,
    message: string,
    author?: Commit["author"],
  ): string {
    const sha = hash(`${this.commits.size}`);
    this.commits.set(sha, { parents, files, message, author });
    return sha;
  }

  /** The files on a branch. */
  files(branch: string): Files {
    return this.commits.get(this.branches.get(branch)!)!.files;
  }

  last(branch: string): Commit {
    return this.commits.get(this.branches.get(branch)!)!;
  }

  /** Commit to a branch from outside the editor. */
  push(branch: string, changes: Record<string, string | null>) {
    const files = { ...this.files(branch) };
    for (const [path, text] of Object.entries(changes))
      if (text === null) delete files[path];
      else files[path] = text;
    this.branches.set(
      branch,
      this.commit([this.branches.get(branch)!], files, "Push"),
    );
  }

  private ancestors(sha: string): Set<string> {
    const out = new Set<string>();
    const visit = (s: string) => {
      if (out.has(s)) return;
      out.add(s);
      this.commits.get(s)!.parents.forEach(visit);
    };
    visit(sha);
    return out;
  }

  /** The newest commit both have. Commits are numbered in the order made. */
  private mergeBase(a: string, b: string): Files {
    const theirs = this.ancestors(b);
    const order = [...this.commits.keys()];
    const shared = [...this.ancestors(a)].filter((s) => theirs.has(s));
    shared.sort((x, y) => order.indexOf(y) - order.indexOf(x));
    return this.commits.get(shared[0])!.files;
  }

  private merge(into: string, from: string): number {
    const [ours, theirs] = [into, from].map((b) => this.branches.get(b)!);
    if (this.ancestors(ours).has(theirs)) return 204;
    const base = this.mergeBase(ours, theirs);
    const files = { ...this.files(into) };
    const other = this.files(from);
    for (const path of new Set([...Object.keys(base), ...Object.keys(other)])) {
      if (other[path] === base[path] || other[path] === files[path]) continue;
      if (files[path] !== base[path]) return 409;
      if (other[path] === undefined) delete files[path];
      else files[path] = other[path];
    }
    this.branches.set(into, this.commit([ours, theirs], files, "Merge"));
    return 201;
  }

  /** Answers in place of `fetch`. */
  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const json = (data: unknown, status = 200) =>
      Response.json(data, { status });
    const missing = () => json({ message: "Not Found" }, 404);

    if (pathname.endsWith("/access_tokens")) {
      this.tokenRequests.push(body);
      return json({
        token: "t",
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      });
    }
    if (pathname === "/graphql") return json(this.graphql(body));

    const path = decodeURIComponent(
      pathname.replace(/^\/repos\/[^/]+\/[^/]+/, ""),
    );
    const at = (pattern: RegExp) => pattern.exec(path)?.slice(1);
    let m: string[] | undefined;

    if ((m = at(/^\/git\/ref\/heads\/(.+)$/))) {
      const sha = this.branches.get(m[0]);
      return sha ? json({ object: { sha } }) : missing();
    }
    if (path === "/git/refs") {
      const name = body.ref.replace("refs/heads/", "");
      if (this.branches.has(name)) return json({}, 422);
      this.branches.set(name, body.sha);
      return json({}, 201);
    }
    if ((m = at(/^\/git\/refs\/heads\/(.+)$/))) {
      if (method === "DELETE")
        return this.branches.delete(m[0])
          ? new Response(null, { status: 204 })
          : missing();
      if (!this.ancestors(body.sha).has(this.branches.get(m[0])!))
        return json({ message: "Update is not a fast forward" }, 422);
      this.branches.set(m[0], body.sha);
      return json({});
    }
    if (path === "/branches")
      return json(
        searchParams.get("page") === "1"
          ? [...this.branches.keys()].map((name) => ({ name }))
          : [],
      );
    if (path === "/merges") {
      const status = this.merge(body.base, body.head);
      return status === 204 ? new Response(null, { status }) : json({}, status);
    }
    if ((m = at(/^\/git\/trees\/(\w+)$/)))
      return json({
        truncated: false,
        tree: Object.keys(this.commits.get(m[0])!.files).map((p) => ({
          path: p,
          type: "blob",
        })),
      });
    if (path === "/git/trees") {
      const files = { ...this.trees.get(body.base_tree) };
      for (const { path: p, content, sha } of body.tree)
        if (sha === null) delete files[p];
        else files[p] = content;
      const sha = hash(`tree ${this.trees.size}`);
      this.trees.set(sha, files);
      return json({ sha }, 201);
    }
    if ((m = at(/^\/git\/commits\/(\w+)$/))) {
      this.trees.set(`tree-${m[0]}`, this.commits.get(m[0])!.files);
      return json({ tree: { sha: `tree-${m[0]}` } });
    }
    if (path === "/git/commits")
      return json({
        sha: this.commit(
          body.parents,
          this.trees.get(body.tree)!,
          body.message,
          body.author,
        ),
      });
    if ((m = at(/^\/contents\/(.+)$/))) {
      if (method === "PUT") {
        const old = this.files(body.branch)[m[0]];
        if ((old === undefined ? undefined : hash(old)) !== body.sha)
          return json({}, 409);
        const text = Buffer.from(body.content, "base64").toString();
        this.branches.set(
          body.branch,
          this.commit(
            [this.branches.get(body.branch)!],
            { ...this.files(body.branch), [m[0]]: text },
            body.message,
            body.author,
          ),
        );
        return json({ content: { sha: hash(text) } });
      }
      const ref = searchParams.get("ref")!;
      const text = this.branches.has(ref) ? this.files(ref)[m[0]] : undefined;
      return text === undefined
        ? missing()
        : json({ sha: hash(text), encoding: "base64", content: base64(text) });
    }
    if ((m = at(/^\/compare\/(.+?)\.\.\.(.+)$/))) {
      const [base, head] = m.map((b) => this.branches.get(b)!);
      const before = this.mergeBase(base, head);
      const after = this.commits.get(head)!.files;
      const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
      return json({
        files: [...paths]
          .filter((p) => before[p] !== after[p])
          .map((filename) => ({
            filename,
            status:
              before[filename] === undefined
                ? "added"
                : after[filename] === undefined
                  ? "removed"
                  : "modified",
          })),
      });
    }
    if (path === "/pulls") {
      const shape = (p: { number: number }) => ({
        number: p.number,
        html_url: `https://github.example/pull/${p.number}`,
      });
      if (method === "POST") {
        const pull = { ...body, number: this.pulls.length + 1 };
        this.pulls.push(pull);
        return json(shape(pull), 201);
      }
      const head = searchParams.get("head")!.split(":")[1];
      return json(
        this.pulls
          .filter((p) => p.head === head && p.base === searchParams.get("base"))
          .map(shape),
      );
    }
    throw new Error(`The fake GitHub has no ${method} ${path}`);
  };

  private graphql({ query, variables }: any) {
    if (query.includes("refs(")) {
      const head = this.ancestors(this.branches.get(variables.head)!);
      return {
        data: {
          repository: {
            refs: {
              pageInfo: { hasNextPage: false, endCursor: "" },
              nodes: [...this.branches].map(([name, sha]) => {
                const mine = this.ancestors(sha);
                return {
                  name,
                  target: {
                    messageHeadline: this.last(name).message,
                    committedDate: "2026-12-01T00:00:00Z",
                    author: { name: "Someone" },
                  },
                  compare: {
                    aheadBy: [...head].filter((s) => !mine.has(s)).length,
                    behindBy: [...mine].filter((s) => !head.has(s)).length,
                  },
                };
              }),
            },
          },
        },
      };
    }
    const repository: Record<string, unknown> = {};
    for (let i = 0; variables[`e${i}`]; i++) {
      const [ref, dir] = variables[`e${i}`].split(":");
      repository[`f${i}`] = {
        entries: Object.entries(this.files(ref))
          .filter(([p]) => p.slice(0, p.lastIndexOf("/")) === dir)
          .map(([p, text]) => ({
            name: p.split("/").pop(),
            type: "blob",
            object: { text },
          })),
      };
    }
    return { data: { repository } };
  }
}
