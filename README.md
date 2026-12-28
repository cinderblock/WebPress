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
  ONE file with a `recurrence:` rule, expanded into dated instances at build.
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
  events/<slug>.md                   # RECURRING series (recurrence: rule, expanded at build)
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

Plugins are typed TS modules, each self-contained (build hooks _and_ its route
components). The bundled ones are in `webpress/plugins/<name>/`; a site can keep
its own anywhere and import it in `webpress.config.ts`. The model is Astro integrations, not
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

The kernel (`webpress/*.ts`) owns the content loader, build orchestrator,
markdown pipeline, and route assembly. It knows nothing about pages, posts, or
events.

## Engine, site, and editor

The repo is a Bun workspace of three packages:

| Package            | Folder      | What it holds                                                                                       |
| ------------------ | ----------- | --------------------------------------------------------------------------------------------------- |
| `webpress`         | `webpress/` | The engine: the kernel and the bundled plugins. Imports nothing from the site by path               |
| `webpress-site`    | `/`         | The starter site: content, theme (`app/`), plugin list, migration and check scripts                 |
| `@webpress/editor` | `editor/`   | The in-browser editor. Edits any WebPress site over GitHub's API, and never imports the site's code |

A site calls the engine from four places: `scripts/build-content.ts`
(`webpress/build`), `app/routes.ts` (`webpress/routes`), `vite.config.ts`
(`webpress/vite`), and `webpress.config.ts` (`webpress/config` and the plugins).

Plugin components do need two things from the site: its generated data and its
theme. They import those through aliases, `~site/` for the site's root and `~/`
for `app/`, set by `webpress/vite` and by `paths` in the site's `tsconfig.json`.
The bundled plugins expect the theme to have `~/components/Prose`,
`~/lib/format`, `~/lib/site`, and `~/lib/useNow`.

The engine isn't on npm yet. It's TypeScript source, which works as a workspace
package but would need a compile step to be installed from a registry.

## Routes

| Path        | Owner                     | Notes                                                |
| ----------- | ------------------------- | ---------------------------------------------------- |
| `/`         | theme (`routes/home.tsx`) | Hero + features, then plugin-contributed sections    |
| `/blog`     | `webpress/plugins/blog`   | Post index                                           |
| `/calendar` | `webpress/plugins/events` | Client-side filter + search over upcoming events     |
| `/event/*`  | `webpress/plugins/events` | Event detail pages (incl. expanded series instances) |
| `*`         | kernel document route     | Any registered document by pathname; 404 otherwise   |

`app/routes.ts` assembles these from the plugin list, and the build writes the
full prerender list that `react-router.config.ts` reads — every URL becomes
static HTML.

## Getting started

```sh
bun install
bun run dev          # dev server at http://localhost:9797
bun run build        # assemble content + prerender all pages
bun run preview      # serve the build as Cloudflare does, at :4173
```

Other scripts: `bun run typecheck`, `bun run fmt`, `bun run test`,
`bun run test:unit`, `bun run lint:content`, `bun run icons`. Append `?light`
to any URL in dev to force light mode.

Files are **LF on disk, even on Windows** with `core.autocrlf=true`: oxfmt
enforces LF, so `.gitattributes` checks files out with LF (`eol=lf`), and a
CRLF file fails `fmt:check` (`bun run fmt` converts it back).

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

The site is served by
[Cloudflare Workers static assets](https://developers.cloudflare.com/workers/static-assets/):
an assets-only Worker (`wrangler.jsonc`, with no Worker script) serves
`build/client` from Cloudflare's edge. Static-asset requests are free and
unmetered. **Workers Builds** builds every push from git: `master` deploys to
production, and every other branch gets its own
[Preview](https://developers.cloudflare.com/workers/previews/) at
`<branch>-webpress.<subdomain>.workers.dev` (marked `noindex`), which the
editor links to as its live preview. The GitHub Actions workflow
(`.github/workflows/ci.yml`) only checks the code (format, paths, characters,
unit tests, types, Playwright, and build) and deploys nothing, so it needs no
Cloudflare secrets.

`wrangler.jsonc` sets:

- `not_found_handling: "404-page"`: unknown paths get `404.html` with a 404
  status (see [below](#unknown-paths-get-a-real-404)).
- `html_handling: "drop-trailing-slash"`: pages are served without a trailing
  slash (`/about`), and WordPress's `/about/` redirects there, so migrated
  links keep working. The build drops the slash from frontmatter `path`s and
  from internal links in content (`webpress/paths.ts`), so either form works
  in a content file. Canonical links (`pageMeta()` in `app/lib/site.ts`) use
  the same form.
- `workers_dev: true`: production is also served on
  `webpress.<subdomain>.workers.dev`, which the editor links to as the live
  site (`editor/src/preview-urls.ts`).
- `preview_urls: true` and `previews: {}`: branches get Previews with the same
  settings as production. `wrangler preview` needs the block, even empty.

A custom domain isn't in `wrangler.jsonc`: the
[ops repo](https://github.com/cinderblock/ops) manages it.

### Setting up a site

1. Set `name` in `wrangler.jsonc` to the site's Worker name, and `url` in
   `content/config/site.json` to its production origin.
2. In the ops repo, give the domain a Worker in
   `cloudflare/config/projects/<project>.yaml`, and apply it. Ops creates the
   Worker and routes the domain to it; this repo deploys what it serves.

   ```yaml
   - domain: example.com
     worker:
       name: example-com
       external: true
       provision: true
     www: redirect
   ```

3. Give the **Cloudflare Workers and Pages** GitHub app access to the repo:
   open https://github.com/settings/installations, then **Configure** on
   Cloudflare Workers and Pages, and pick **All repositories** or add the repo
   under **Only select repositories**. Without it, nothing ever builds, and
   nothing says why.
4. Connect Workers Builds. Open
   `https://dash.cloudflare.com/<account-id>/workers/services/view/<worker>/production/settings`,
   then **Build**, then **Connect**:

   | Setting                                        | Value                                                  |
   | ---------------------------------------------- | ------------------------------------------------------ |
   | Git account                                    | `cinderblock`                                          |
   | Repository                                     | the site's repo                                        |
   | Production branch                              | `master`                                               |
   | Disable builds                                 | off                                                    |
   | Build command                                  | `bun run build`                                        |
   | Deploy command                                 | `bunx wrangler deploy`                                 |
   | Previews Base tab: Builds for Preview branches | on                                                     |
   | Previews Base tab: Preview command             | `bunx wrangler preview`                                |
   | Advanced: Path (root directory)                | `/`                                                    |
   | Advanced: API token (dropdown)                 | the account's existing Workers Builds token, or create |
   | Advanced: Variables                            | none (or `SITE_URL`, below)                            |
   | Advanced: Build caching                        | on                                                     |

   Set the Previews Base settings before pushing any other branch: a branch's
   Preview copies them when it first builds and keeps them. A `SITE_URL` build
   variable makes `sitemap.xml` and `robots.txt` use that origin instead of
   `url` from `content/config/site.json` (canonical links always use `url`).

5. Push a commit to `master`. Connecting doesn't start a build; the next push
   does. If a push starts no build, give Cloudflare's GitHub app access to the
   repo, under **Configure** at https://github.com/settings/installations, and
   push again.

Deleting a branch on GitHub deletes its Preview. The editor is a separate
Worker with its own setup; see [The editor](#the-editor).

### Unknown paths get a real 404

The kernel's catch-all route renders the not-found page for `/404`, which the
build prerenders and moves to `build/client/404.html`. Workers static assets
serves it with a 404 status for any path that isn't a page or a file. Without
it, unknown paths would get a page and a 200, which search engines treat as a
soft 404. `bun run build` ends with `scripts/check-build.ts`, which fails the
build if `404.html` is missing or isn't the not-found page (it looks for
`data-not-found`, on the not-found page's `<main>` in
`app/routes/document.tsx`).

### Headers and redirects

`public/_headers` sets security headers on every page. Its
`Content-Security-Policy` has no `script-src`, because React Router writes
inline scripts into each page. Don't add a year-long `immutable` cache for
`/assets/`: a `_headers` rule also applies to the 404 for a missing file there,
which a page can hit just after a deploy, and the browser would keep that 404.
The default (`max-age=0, must-revalidate` with an ETag) costs one 304 per asset
per visit instead. `public/_redirects` maps old WordPress URLs (`/events/`,
`/feed/`) to their replacements. Workers static assets reads both from the
build output and serves neither.

### Preview locally

Serve the build as Cloudflare does, with `wrangler.jsonc`, `_headers`, and
`_redirects`:

```sh
bun run build
bun run preview
```

It listens on port 4173 (set in `wrangler.jsonc`) on every interface. The
`hosting` Playwright project (`tests/hosting.spec.ts`) runs against it and
checks the 404 status, the headers, trailing slashes, and the redirects. If the
port fails with "Address already in use" on Windows, Hyper-V may have reserved
it (check with `netsh int ipv4 show excludedportrange protocol=tcp`).

`bun run deploy` builds and deploys by hand, with your own wrangler login.

## Images in the theme

Raster images the theme or a plugin's components show (photos, screenshots)
live in `app/`, not `public/`, and are shown with `<Picture>`
(`app/components/Picture.tsx`). Importing one with `?picture` makes the build
convert it with [vite-imagetools](https://github.com/JonasKruckenberg/imagetools)
and sharp:

```tsx
import { Picture } from "~/components/Picture";
import screenshot from "~/images/screenshot.png?picture";

<Picture src={screenshot} alt="The dashboard" />;
```

- **Formats**: AVIF, WebP, and a fallback (PNG for a PNG source, JPEG
  otherwise), each at widths of 640, 960, 1280, 1920, and 2560 pixels, never
  wider than the source. Files are named by content hash in `/assets/`, and
  metadata (EXIF, GPS) is removed.
- **Markup**: a `<picture>` with a `<source>` per format and an `<img>` with
  the source's `width` and `height`, so the page doesn't shift as it loads.
- **Loading**: lazy and async by default. Give the largest image above the fold
  `priority` to load it right away at high priority (`fetchpriority="high"`).
- **`sizes`**: defaults to the full viewport width, up to the image's own
  width. Pass the width it's really shown at so phones don't fetch a desktop
  file.
- **Per image**: directives before `picture` override the preset, e.g.
  `./logo.png?w=200;400&picture`. `picture` must come last in the query for
  TypeScript to type it. The preset is in `vite.config.ts`.

`bun run build` fails if a theme `<img>` has no `width` and `height`, or is a
raster image that isn't a `<Picture>` of a `?picture` import (one in `public/`,
say). SVGs can be plain `<img>`s, with `width` and `height`.

**Content images are exempt.** Images in Markdown content render inside
`.prose` and go through [Media](#media) instead (`webpress/media.ts` and
`content/config/media.json`).

## Icons and social card

`public/favicon.svg` is the icon, and `assets/og.svg` is the 1200×630 card
shown when a link is shared (`og:image`). After editing either, run
`bun run icons` and commit the PNGs it writes (`public/favicon-32.png`,
`public/apple-touch-icon.png`, `public/og.png`). Every route's `meta` uses
`pageMeta()` from `app/lib/site.ts` for its title, description, canonical
link, and social cards.

## The editor

`editor/` is a second, separate Worker (`webpress-edit`): a small API that
commits as a GitHub App, and a page with rich text (Milkdown) and Markdown
(Monaco) modes. Each person gets a draft branch of their own, with a preview from
Workers Builds, and "Send for review" opens a pull request. Cloudflare Access
decides who can sign in. `bun run setup:editor` walks through the one-time setup.

The same editor can also serve many sites, for people who each have their own. They
sign in with passkeys, and publish straight to their live site. See
[One editor for many sites](editor/README.md#one-editor-for-many-sites).

The editor reads a site through its repository, so it needs only three things
from one:

- The content layout described in [Content pipeline](#content-pipeline).
- Workers Builds, with previews on for branches (see
  [Deployment](#deployment--cloudflare-workers-static-assets)).
- `webpress.editor.json` at the root, which lists the files the editor may
  change, and the addresses that code serves rather than content (so that links
  to them don't look broken).

See [editor/README.md](editor/README.md).

## Provenance

Extracted from the [svdsa.org rebuild](https://github.com/cinderblock/svdsa.org),
where this engine first replaced a live WordPress + The Events Calendar site.

## License

- **Everything outside `editor/`** (the engine, plugins, theme, starter content,
  and scripts) is under the [MIT license](LICENSE). Your site, its design, and
  its content are yours to license as you like.
- **`editor/`** is under the [GNU AGPL, version 3 only](editor/LICENSE). If you
  modify the editor and let others use it over a network, you must offer them
  your modified source.

Code in `editor/` may import from the rest of the repo, but nothing outside
`editor/` may import from it: that would bring AGPL code into MIT code.
