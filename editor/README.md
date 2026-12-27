# The WebPress editor

Edit a WebPress site in the browser, with no git and no GitHub account. It's a
Cloudflare Worker of its own, separate from the site's. The site stays static, and
its git repository stays the only place its content lives.

## What it does

- **Rich text or Markdown** for pages, posts, and events, and plain text for the
  JSON in `content/config/`. A file you didn't change is never rewritten.
- **Your own draft.** Saving commits to `draft/<you>/<branch>`, in your name, and
  Workers Builds gives that branch a preview of the whole site. Any number of
  files can go in one draft. An older draft takes in what has been published
  since each time you save to it.
- **Send for review** opens a pull request from the draft. **Discard draft**
  deletes it.
- **New** pages, posts, and events, with the address shown before anything is
  created.
- **Events that repeat**, without writing a rule: pick the days, skip a date, add
  an extra one, and see which dates are next.
- **Change address** moves a file and redirects its old address in
  `public/_redirects`, in one commit.
- **Checks on every save**: the site's own style rules
  (`content/config/style-rules.json`), and links to pages that don't exist.
- **All branches**, each with its preview, for trying out something bigger.
- **Links into the editor**: `?url=/about` opens the file behind a page, and
  `?path=content/pages/about.md` opens a file.

If two people change one file, whoever saves second is told, and can keep their
version on a new branch.

## What a site needs

- WebPress's content layout (see
  [Content pipeline](../README.md#content-pipeline)).
- Workers Builds, with previews on for branches (see
  [Deployment](../README.md#deployment--cloudflare-workers-static-assets)).
- `webpress.editor.json` at the root of the repository, on the branch that's live:

  ```json
  {
    "editable": ["content/pages/**/*.md", "content/config/*.json"],
    "routes": ["/blog", "/calendar"]
  }
  ```

  `editable` lists what the editor may change: `*` matches within a folder, and
  `**` matches any depth. Whatever it says, the editor only ever changes `.md` and
  `.json` files, and never this file or one in a folder starting with a dot.
  `routes` lists addresses that come from code, so links to them pass the check.

## Set it up

```sh
bun run setup
```

It's safe to run again: it picks up at the first step that isn't done. It walks
through:

1. **The site**: its repository, the branch that's live, and the Worker that
   serves it.
2. **A GitHub App** that commits, with read and write access to Contents and Pull
   requests, installed on that one repository.
3. **Cloudflare Access**, which decides who can sign in.
4. **The Worker**, and the App's private key as its one secret. Everything else is
   in `vars` in `wrangler.jsonc`.

`/health` answers 200 once nothing is missing, and names what is until then.

In the repository's settings on GitHub, turn on **Automatically delete head
branches**, so that a merged draft doesn't linger.

If the editor has a domain of its own, turn off its workers.dev address, and set
`WORKERS_SUBDOMAIN` so it can still find previews.

## Security

- **Sign-in.** Every request has to carry a Cloudflare Access token, and the
  editor checks its signature, its issuer, and that it was made for this
  application. Until `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are set, it
  refuses everyone. `REQUIRE_ACCESS=false` turns that off, for running the editor
  on your own computer, and a red banner says so.
- **What it can write.** A draft gets built, so someone who could change code could
  run it in the build. `editable` is always read from the live branch, never from
  a draft, so nobody can add to it by editing it.
- **What the App can do.** Each request to GitHub uses a token for the one
  repository, limited to its contents and pull requests.
- **Other sites** can't make changes with your sign-in: changes have to be sent as
  JSON, which a browser won't do across sites without permission.

## How it's put together

| Where             | What                                                                    |
| ----------------- | ----------------------------------------------------------------------- |
| `src/index.ts`    | The Worker: who you are, which site, then the action                    |
| `src/api.ts`      | Every action: list, open, save, create, rename, publish, and so on      |
| `src/sites.ts`    | Which sites there are, and for whom. Today, one, from the variables     |
| `src/signin/`     | Who is asking. Today, Cloudflare Access                                 |
| `src/publish/`    | How a draft goes live. Today, a pull request                            |
| `src/git/`        | GitHub, and how branches are named                                      |
| `src/settings.ts` | `webpress.editor.json`                                                  |
| `src/content/`    | Rules about content, with no network: addresses, redirects, new files   |
| `web/`            | The page itself, in React                                               |
| `tests/`          | The editor in a real browser, against its real Worker and a fake GitHub |

`sites.ts`, `signin/`, and `publish/` are the places to add another way of doing
things, such as one editor for several sites, without touching the rest.

The editor imports from the engine (`webpress/…`), and never from a site.

## Work on it

```sh
bun run dev         # the page, at http://localhost:9998
bunx wrangler dev   # the Worker, which the page sends /api to

bun run test:unit
bun run test        # in a browser
bun run typecheck
```

`wrangler dev` needs `bun run build` to have run once, and everything in `vars`
except the two for Cloudflare Access. Put these in `.dev.vars`, which git
ignores:

- `REQUIRE_ACCESS=false`.
- `WORKERS_SUBDOMAIN`, since the editor can't work it out from `localhost`.
- `GH_PRIVATE_KEY`, in PKCS#8 form (`setup` prints the command that converts it).
- `GH_REPO`, set to a repository you can experiment on: the editor commits to it
  for real.

## License

[GNU AGPL, version 3 only](LICENSE), unlike the rest of the repo, which is MIT.
See [License](../README.md#license) in the main README. The AGPL entitles the
people who use an editor to its source, so its page links to it: if you change the
editor, point `SOURCE_URL` in `web/app.tsx` at your version.
