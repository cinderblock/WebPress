# WebPress

**A WordPress replacement for essentially-static sites.**

Most WordPress sites don't need a server. Pages, blog posts, even an events
calendar — it's content that changes occasionally, not per-request. Running
PHP + a database + a cache layer to re-render the same page for every visitor
is overkill. WebPress flips the model:

- **Pure static output** — every page is prerendered to plain HTML at build
  time (React Router SSG) and served from Cloudflare's edge. No runtime, no
  database, no attack surface, effectively free hosting.
- **Content lives in git** — one Markdown file per page/post/event, YAML
  frontmatter, committed to the repo. Every change is a diff with an author;
  every branch gets a preview URL.
- **WYSIWYG for non-git users** — a hosted in-browser editor (Milkdown +
  Monaco) that commits to a draft branch through a GitHub App and opens a PR.
  Contributors never see git; maintainers get reviewable changes. See
  **[docs/editing.md](docs/editing.md)**.
- **Events without a plugin** — recurring series are ONE file with a
  `repeats:` rule, expanded into dated instances by the daily rebuild.
- **WordPress migration built in** — a one-shot importer pulls pages, posts,
  and events (The Events Calendar supported) out of the WP REST API and
  preserves the old URLs.

The starter content in this repo doubles as WebPress's own demo/docs site.

## Content pipeline

Content is **one Markdown file per item** — adding a post/event is a new
file, never an edit to a shared file (no merge conflicts, no unbounded
growth):

```
content/
  posts/<year>/<date>-<slug>.md      # bucketed by publish year
  events/<slug>.md                   # RECURRING series (repeats: rule, expanded at build)
  events/<year>/<slug>-<date>.md     # one-off instances, bucketed by year
  pages/<url-path>.md                # mirrors the page URL path
  config/*.json                      # site identity, nav, socials, style rules
```

These files are the **source of truth**. The aggregate JSON the app imports
is a generated, git-ignored build artifact (`content/generated/`) — never
hand-edited, never committed.

| Script                        | Command                 | What it does                                                                                                                           |
| ----------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/fetch-wp-content.ts` | `bun run migrate <url>` | One-time migration: pulls a WordPress site (`WP_SITE` env or CLI arg) into the per-item Markdown tree above.                           |
| `scripts/build-content.ts`    | `bun run build:content` | Network-free. Renders Markdown → HTML, expands recurring events, assembles `content/generated/*.json` plus `sitemap.xml`/`robots.txt`. |
| `scripts/lint-content.ts`     | `bun run lint:content`  | House-style checks from `content/config/style-rules.json`. `--fix` applies suggestions. The in-browser editor runs the same rules.     |

Site identity (name, tagline, canonical URL, timezone) and navigation are
data in `content/config/` — the layout/structure stays in code.

## Routes

| Path        | Route                 | Notes                                                  |
| ----------- | --------------------- | ------------------------------------------------------ |
| `/`         | `routes/home.tsx`     | Landing: hero, features, upcoming events, latest posts |
| `/calendar` | `routes/calendar.tsx` | Client-side filter + search over upcoming events       |
| `/blog`     | `routes/blog.tsx`     | Post index                                             |
| `/event/*`  | `routes/event.tsx`    | Event detail pages (incl. expanded series instances)   |
| `*`         | `routes/content.tsx`  | Every page + post, matched by pathname; 404 otherwise  |

All paths are enumerated in `react-router.config.ts` and prerendered to
static HTML at build.

## Getting started

```sh
bun install
bun run dev          # dev server at http://localhost:9797
bun run build        # assemble content + prerender all pages
bun run preview      # preview the built static site
```

Other scripts: `bun run typecheck`, `bun run fmt`, `bun run test`,
`bun run lint:content`. Append `?light` to any URL in dev to force light mode.

## Deployment — Cloudflare Workers Static Assets

The site deploys as an **assets-only Worker** (`wrangler.jsonc`): Cloudflare
serves the prerendered `build/client` from its edge. Static-asset requests
are free and unmetered on the free tier; custom domains are supported.

Deploys and **per-branch preview URLs** use Workers Builds (the Pages-style
Git integration for Workers):

1. Push this repo to GitHub/GitLab.
2. Cloudflare dashboard → Workers & Pages → Create → **Import a repository**.
3. Build command `bun run build`; deploy command `npx wrangler deploy`.
   Production branch `master`.
4. (Optional) set a `SITE_URL` build variable so `sitemap.xml`/`robots.txt`
   use the deployed origin instead of `url` from `content/config/site.json`.
5. Push to `master` → production; push a branch / open a PR → a preview URL.

`.github/workflows/ci.yml` runs format/typecheck/test/build on every push
and PR (no Cloudflare secrets needed — Workers Builds does the deploying).

## The editor

`editor/` is a second, separate Worker (`webpress-edit`): a small API that
authenticates as a GitHub App plus a static SPA with WYSIWYG (Milkdown) and
raw (Monaco) modes. Editors get a per-user draft branch, live preview via the
branch's Workers Build, and a one-click "publish" that opens a PR. Access is
gated by Cloudflare Access. `bun run setup:editor` walks through the
one-time setup (GitHub App, secrets, Access policy). See
[editor/README.md](editor/README.md).

## Provenance

Extracted from the [svdsa.org rebuild](https://github.com/cinderblock/svdsa.org),
where this engine first replaced a live WordPress + The Events Calendar site.
