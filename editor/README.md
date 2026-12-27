# webpress-edit — the in-browser editor

A **separate** Cloudflare Worker from the production `webpress` site (which
stays pure static). It lets site editors — signed in via **Cloudflare Access**,
no git account needed — edit content in the browser. Git stays the single
source of truth.

## How editing works

- Content bodies are **real Markdown**; the WYSIWYG edits structure, not raw
  `<p>` soup. Embeds Markdown can't express (scripts, iframes, styled divs)
  survive as raw HTML blocks.
- Each editor gets **one draft workspace branch per base** —
  `draft/<who>/<base>` — so single- AND multi-file edits accumulate together.
  Every save is a commit authored as the editor (bot credential signs it).
- The draft branch's **Workers Build is the live preview** (link in the draft
  bar and after each save).
- **Publish opens a PR** from the draft into its base; review + merge happen on
  GitHub, so nothing lands on `master` unreviewed. **Discard** deletes the
  draft branch. The App needs "Pull requests: Read & write" for publish.
- **+ branch** creates real branches (e.g. `theme/…`) to edit against.

## UI

Vite-built SPA (`web/`) served by the Worker's Static Assets binding (Worker
keeps `/api/*`): grouped file browser (sections + year buckets, draft-edit
dots), prominent title + typed metadata widgets (toggles, date pickers, comma
lists; legacy `id`/`slug`/`path` collapsed under _advanced_), two lossless
body-editing modes (Milkdown WYSIWYG ↔ Monaco Markdown, lazy-loaded), and full
system dark mode.

## API

`/api/me` · `/api/health` · `/api/branches` · `/api/list?base=` ·
`/api/item?path=&base=` (serves the drafted version when one exists) ·
`/api/status?base=` (changed files + open PR) · `POST /api/save` ·
`POST /api/publish` · `POST /api/discard` · `POST /api/branch`

## Layout

```
editor/
  wrangler.jsonc        # webpress-edit Worker config (nodejs_compat; assets binding)
  vite.config.ts        # builds web/ → dist/
  tsconfig.json         # SPA + Worker types
  src/index.ts          # Worker entry — owns /api/* (assets serve the SPA)
  src/git/github.ts     # GitHub App auth + REST/GraphQL (read/write/branch/commit/compare/PR/titles)
  src/content/
    serialize.ts        # parse/serialize .md + slug/branch helpers (host-agnostic)
  web/                  # the editor SPA (React)
    app.tsx             # shell: base picker, draft bar, publish/discard, save
    filelist.tsx        # grouped content browser
    frontmatter.tsx     # typed metadata form (touched-fields-only round-trip)
    editors/            # wysiwyg.tsx (Milkdown), raw.tsx (Monaco), monaco-setup.ts
    api.ts, main.tsx, index.html, styles.css
  dist/                 # Vite build output (git-ignored)
```

## Security

Editor requests are authenticated by **verifying the Cloudflare Access JWT**
(`Cf-Access-Jwt-Assertion`) against the team's JWKS, pinning the application
`aud` — set `CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD` (via `setup:editor`) on
any internet-exposed deploy. Without them the Worker falls back to trusting the
injected email header, which is only safe for local `wrangler dev`. Because the
JWT can't be forged, verification holds even if the Worker is reachable off its
Access-gated hostname — but you should still disable its `*.workers.dev` route
so there's no un-gated path. Writes are scoped to
`content/{pages,posts,events,config}/**.md` server-side (`isEditablePath`), so
an editor can't commit build config, workflows, or scripts to a draft branch
that a preview build would execute.

## Next

New-file creation, structured event fields, config (.json) editing, GitLab
adapter (the `GIT_HOST` seam is already there).

## Develop

```sh
bun run editor:dev      # Vite dev server (web/), proxies /api → wrangler dev
bun run editor:build    # build the SPA → editor/dist
bun run editor:deploy   # build + wrangler deploy
```

## Deploy / configure

```sh
bun run setup:editor          # guided: GitHub App, deploy, secrets, Access
cd editor && bunx wrangler deploy
```

Secrets are set with `wrangler secret put …` (never committed). The git host is
selected by the `GIT_HOST` var (`github` today; a `gitlab` adapter is the
planned alternative); only the adapter + credential differ — identity, drafts,
publish, and Access are host-agnostic.

## License

[GNU AGPL, version 3 only](LICENSE), unlike the rest of the repo, which is MIT.
See [License](../README.md#license) in the main README.
