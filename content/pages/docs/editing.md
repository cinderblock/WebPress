---
id: 1004
slug: editing
path: /docs/editing
title: Editing
modified: '2026-12-27T12:00:00'
order: 3
---

Everything on a WebPress site is a Markdown file in git — but that does not mean every editor has to use git. WebPress supports a spectrum of workflows, and they all converge on the same thing: a commit, a preview, and a pull request.

## The spectrum

**In the browser.** Non-technical collaborators edit pages visually in the browser — no accounts on new tools, no local setup, no Markdown knowledge required. Saving creates a commit on a draft branch and hands back a live preview URL. When the change is ready, one click opens a pull request for review. Style rules and links are checked at save time, so problems are caught while editing, not in review.

Anyone who prefers Markdown can switch to it at any time, in the same editor. The editor also adds pages, posts, and events, including events that repeat, and it can change a page's address, leaving a redirect behind.

**On GitHub.** Already have a GitHub account, but don't want a local checkout? Edit the file directly on GitHub. The frontmatter schemas are documented in [Content Model](/docs/content-model), and CI runs the content linter on every pull request.

**Full git.** Clone, branch, edit in your editor of choice, run `bun run lint:content`, push. Every branch gets its own live preview deployment. This is also where code changes happen — for developers there is no separate "admin" surface, just the repository.

## Why converge on pull requests?

* **Review** — content changes get the same lightweight review as code, with a live preview link instead of guesswork.
* **History** — every change is attributed and revertable; there is no separate audit-log system to maintain.
* **Safety** — nothing reaches the live site until it merges, and the main branch is always deployable.

The result: an editor who has never heard of git and a maintainer living in the terminal are collaborating in the same repository, on the same content, with the same safety net.
