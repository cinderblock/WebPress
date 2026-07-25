---
id: 1001
slug: about
path: /about/
title: About WebPress
modified: '2026-07-24T12:00:00'
order: 1
---

WebPress is a WordPress replacement for sites that are *essentially static* — the kind of site whose content changes a few times a week, not a few times a second. Most organizational websites (clubs, nonprofits, local chapters, small businesses) are exactly this: pages, a blog, and a calendar. Running a database, a PHP fleet, and a plugin ecosystem to serve them is overkill, and so is re-rendering every page on every request.

## The idea

**Prerender everything.** Every page, post, and event is built ahead of time and served as static output from a CDN edge. There is no origin server to slow down, fall over, or get hacked. A typical site fits comfortably in Cloudflare's free tier.

**Content lives in git.** Each page, post, and event is one Markdown file with YAML frontmatter, committed to the repository. History, review, blame, and rollback come for free — no export plugins, no opaque database dumps. Because every item is its own file, two people adding content never conflict on a shared file.

**Previews per branch.** Every branch deploys to its own preview URL, so any change — content or code — can be seen live before it lands.

**A WYSIWYG editor for everyone else.** Not everyone on a team wants to learn git, and they shouldn't have to. WebPress ships an in-browser editor that lets non-technical collaborators edit pages visually; behind the scenes their changes become commits on a draft branch, get a live preview, and arrive as a pull request for review. See [Editing](/docs/editing/) for the full spectrum.

**Escape hatch included.** If you are leaving WordPress, the migration tool pulls your existing pages, posts, and events (including The Events Calendar) through the public REST API and converts them to Markdown files. Old URLs keep working.

## What it is not

WebPress is not an app framework. If your site is truly dynamic — per-user dashboards, live data on every request — server-side rendering per request is the right tool and you should use one built for that. WebPress bets the other way: for sites that are mostly read and rarely written, static-first is simpler, faster, cheaper, and harder to break.

Ready to try it? Start with [Getting Started](/docs/getting-started/).
