---
id: 2001
slug: hello-webpress
path: /2026/07/24/hello-webpress
title: 'Hello, WebPress'
date: '2026-07-24T09:00:00'
modified: '2026-07-24T09:00:00'
excerpt: >-
  WebPress is a WordPress replacement for essentially-static sites:
  prerendered pages, content as Markdown in git, and an in-browser WYSIWYG
  editor for everyone who would rather not learn git.
categories:
  - Announcements
tags:
  - release
---

Today we are publishing WebPress: a WordPress replacement for sites that are essentially static.

Most organizational websites are pages, a blog, and a calendar. They change a few times a week. Yet the default way to run them — WordPress — means a database, a PHP runtime, a plugin treadmill, and a login page that the whole internet gets to probe. And the modern alternative, server-side rendering on every request, spends compute answering the same question with the same answer thousands of times a day.

WebPress bets the other way:

* **Prerender everything.** The whole site is built ahead of time and served from the CDN edge. Fast by default, nothing to hack, and it fits in Cloudflare's free tier.
* **Content is Markdown in git.** One file per page, post, or event. History, review, and rollback are just git. Recurring events are one file with a `recurrence:` block, not hundreds of generated copies.
* **Everyone can edit.** An in-browser WYSIWYG editor turns visual edits into commits on a draft branch, with a live preview and a pull request at the end. Git users skip the middleman.
* **WordPress migration built in.** Point the migration tool at an existing site and it converts every page, post, and event — The Events Calendar included — into Markdown files, preserving URLs.

This site is itself a WebPress site: these docs, this post, and the events on the [calendar](/calendar) are Markdown files in the repository, and the page you are reading was prerendered from them.

To try it, start with [Getting Started](/docs/getting-started) — and join the weekly community call on the [calendar](/calendar) if you want to talk to the maintainers.
