---
id: 1002
slug: getting-started
path: /docs/getting-started/
title: Getting Started
modified: '2026-07-24T12:00:00'
order: 1
---

WebPress uses [Bun](https://bun.sh) as its runtime and package manager. Clone the repository, then:

```sh
bun install
```

## Develop

```sh
bun run dev
```

This assembles the content (Markdown → JSON, see [Content Model](/docs/content-model/)) and starts the dev server with hot reload. Edit a file under `content/` or `app/` and the browser updates.

Useful scripts:

```sh
bun run build:content   # rebuild the generated content JSON only
bun run lint:content    # check content against the style rules
bun run typecheck       # TypeScript
```

## Build

```sh
bun run build
```

Produces the prerendered site. The content build runs first automatically, so the output always reflects what is committed under `content/`.

## Deploy

WebPress targets Cloudflare Workers (static assets + prerendered routes) and fits in the free tier for typical sites:

```sh
bun run deploy
```

Pushing a branch deploys a per-branch preview, so every pull request — content or code — can be reviewed against a live URL before merging. A scheduled daily rebuild keeps time-based content fresh (for example, the rolling window of upcoming [recurring events](/docs/content-model/)).

## Migrating from WordPress

If you have an existing WordPress site, pull its content into the repo:

```sh
bun run migrate https://your-wordpress-site.example
```

This reads the public WordPress REST API (and The Events Calendar API, if present) and writes every page, post, and event as a Markdown file under `content/`. Review the result, commit, and your WordPress install can retire.
