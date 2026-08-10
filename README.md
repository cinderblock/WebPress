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
- **Plugins, not forks** — pages, blog, events, and sitemap are all plugins
  built on a public API. Add one and it wires up its own content type, routes,
  prerendered URLs, and home-page section; remove one and it takes them all
  with it. See [Plugins](#plugins).
- **Events without an events plugin's worth of tables** — recurring series are
  ONE file with a `repeats:` rule, expanded into dated instances at build.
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

| Script                        | Command                 | What it does                                                                                                                       |
| ----------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/fetch-wp-content.ts` | `bun run migrate <url>` | One-time migration: pulls a WordPress site (`WP_SITE` env or CLI arg) into the per-item Markdown tree above.                       |
| `scripts/build-content.ts`    | `bun run build:content` | Runs the plugin build (`webpress/build.ts`): Markdown → HTML, collections → `content/generated/*`, then each plugin's emit hook.   |
| `scripts/lint-content.ts`     | `bun run lint:content`  | House-style checks from `content/config/style-rules.json`. `--fix` applies suggestions. The in-browser editor runs the same rules. |

Site identity (name, tagline, canonical URL, timezone) and navigation are
data in `content/config/` — the layout/structure stays in code.

### Media

`bun run scripts/fetch-media.ts <export.xml>` pulls the uploads your content
actually references — not the whole media library, which in a real migration
was 231 unused files and 130 MB — and rewrites every `wp-content/uploads`
URL to a local `/media/...` path, so the site stops hot-linking WordPress.

Images over 2000px on the long edge are downscaled and re-encoded (format
preserved, since content references the exact filename). One real flyer scan
went from 27.7 MiB to 413 KB. `--max-dimension`, `--quality` and
`--no-optimize` control it; `content/media-manifest.json` records the
settings and every file's original and stored size, so raising the ceiling
later is a re-run with `--force`, not an archaeology project.

**Untouched originals are kept in `media-originals/` by default** (gitignored
— they're for archiving, not for serving). This matters because:

> Once the source WordPress is switched off, the full-resolution originals
> cannot be re-fetched. Copy them somewhere durable **before** retiring it.

Verify it actually completed with `bun run verify:archive`, which compares
the manifest against what is on disk. It checks SIZE, not just existence —
an interrupted transfer leaves a file that exists but archives nothing.

The archive is a plain directory tree, so push it wherever your organisation
already keeps files — drag it into a shared drive, or use
[rclone](https://rclone.org/), which handles Google Drive (including Shared
Drives), Dropbox, S3, R2 and Box, and resumes:

```sh
rclone copy media-originals "gdrive:Website Archive/media-originals" --progress
```

WebPress deliberately has no built-in cloud uploader: that would mean owning
OAuth tokens and each provider's quirks, to do worse what a dedicated sync
tool already does well.

## Plugins

Everything above the kernel is a plugin, listed in **`webpress.config.ts`**:

```ts
export default defineConfig({
  plugins: [
    pages({ exclude: ["/", "/blog", "/calendar"] }),
    blog(),
    events(),
    sitemap(),
  ],
});
```

Comment out `events()` and the calendar route, every event detail page, the
home-page events strip, and the event URLs in the sitemap all disappear —
no other file changes.

Plugins are typed TS modules in `plugins/<name>/`, each self-contained (build
hooks _and_ its route components). The model is Astro integrations, not
WordPress hooks: explicit registration, no runtime discovery, no hook-name
strings — so everything is type-checked and tree-shaken, and installing a
plugin is a reviewable diff.

| Hook          | What it does                                                       |
| ------------- | ------------------------------------------------------------------ |
| `collections` | own a `content/<dir>` tree: frontmatter → records → generated JSON |
| `markdown`    | add remark/rehype plugins to the shared processor                  |
| `routes`      | contribute React Router routes and prerendered URLs                |
| `documents`   | register a collection as path-addressable documents                |
| `sections`    | render into a theme slot (e.g. the home page)                      |
| `emit`        | derive extra outputs from the finished build (feeds, indexes, …)   |

The bundled `typography` plugin is the smallest example of the `markdown`
hook — it's a config object wrapping `remark-smartypants`, and that's the
whole plugin.

Because markdown rendering is remark/rehype, a plugin can carry existing
remark/rehype plugins along and inherit that whole ecosystem.

The kernel (`webpress/`) owns the content loader, build orchestrator, markdown
pipeline, theme shell, and the catch-all document route. It knows nothing
about pages, posts, or events.

## Routes

| Path        | Owner                     | Notes                                                |
| ----------- | ------------------------- | ---------------------------------------------------- |
| `/`         | theme (`routes/home.tsx`) | Hero + features, then plugin-contributed sections    |
| `/blog`     | `plugins/blog`            | Post index                                           |
| `/calendar` | `plugins/events`          | Client-side filter + search over upcoming events     |
| `/event/*`  | `plugins/events`          | Event detail pages (incl. expanded series instances) |
| `*`         | kernel document route     | Any registered document by pathname; 404 otherwise   |

`app/routes.ts` assembles these from the plugin list, and the build writes the
full prerender list that `react-router.config.ts` reads — every URL becomes
static HTML.

## Getting started

```sh
bun install
bun run dev          # dev server at http://localhost:9797
bun run build        # assemble content + prerender all pages
bun run preview      # preview the built static site
```

Other scripts: `bun run typecheck`, `bun run fmt`, `bun run test`,
`bun run test:unit`, `bun run lint:content`. Append `?light` to any URL in dev
to force light mode.

### Consistency checks

Two guards run in CI and pre-commit, because both catch things that are
invisible in review and only break for _someone else_:

- **`bun run check:paths`** — filenames a Windows checkout can't represent:
  reserved device names (`con.md`, `aux/`), the characters `< > : " | ? *`,
  control characters, trailing dots/spaces, case-insensitive collisions, and
  `Index.tsx`-style names that shadow a directory's `index` module.
- **`bun run check:chars`** — curly quotes and primes (editor autocorrect
  silently swaps `'` for `'`, so identical-looking text stops matching in
  greps and diffs), plus invisible characters: non-breaking spaces,
  zero-width spaces, BOMs, soft hyphens, and bidirectional overrides (the
  "Trojan Source" class, where displayed code differs from what compiles).
  `--fix` applies every correction.

`check:chars` is a denylist, not an ASCII rule: em dashes, ellipses, accented
letters, and emoji are house style and pass untouched. **Write straight
quotes in source** — the `typography` plugin renders them as proper curly
quotes in the HTML, so the source stays greppable and the output still reads
like it was typeset.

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
