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
- **Send for review** opens a pull request from the draft. Where nobody needs to
  review, **Publish** puts it on the live site. **Discard draft** deletes it.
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

## Two ways to run it

|                | One site                   | Many sites                               |
| -------------- | -------------------------- | ---------------------------------------- |
| **For**        | A club or an organization  | Several people, each with their own site |
| **Signing in** | Cloudflare Access          | Passkeys, made from a link you send      |
| **Publishing** | A pull request, for review | Straight to the live site, or a review   |
| **Sites**      | Variables                  | A D1 database                            |
| **Its config** | `wrangler.jsonc`           | `wrangler.shared.jsonc`                  |
| **Its Worker** | `src/index.ts`             | `src/shared.ts`                          |

Either way it's the same editor, in its own Worker, and the sites stay static.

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

## One editor for one site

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

## One editor for many sites

1. Copy `wrangler.shared.example.jsonc` to `wrangler.shared.jsonc`, and put in the
   editor's own address, in both `routes` and `EDITOR_URL`. Choose it for good:
   passkeys are tied to it, so moving means a new link for everyone.
2. Create the database with `bunx wrangler d1 create webpress-edit`, and put its id
   in the config.
3. Create a GitHub App with read and write access to Contents and Pull requests.
   Put its Client ID in `GH_APP_ID` (the App ID works too), and install it on the
   sites' repositories, and only those. The number at the end of the installation's address on GitHub is what
   `--installation` takes below.
4. Deploy with `bun run deploy:shared`, which also brings the database up to date.
5. Set the two secrets. `GH_PRIVATE_KEY` is the App's key, converted from the form
   GitHub gives it in (PKCS#1) to PKCS#8. `AUTH_SECRET` signs the cookies.

   ```sh
   openssl pkcs8 -topk8 -nocrypt -in key.pem \
     | bunx wrangler secret put GH_PRIVATE_KEY --config wrangler.shared.jsonc
   openssl rand -base64 32 \
     | bunx wrangler secret put AUTH_SECRET --config wrangler.shared.jsonc
   ```

`/health` answers 200 once nothing is missing, and names what is until then.

`wrangler.shared.jsonc` has nothing secret in it, but it does say where your
editor is. If your copy of WebPress is public, you may not want to commit it.

### Sites and people

There's no admin page. These commands change the database:

```sh
# Add a site, or change one
bun run people site jane --repo family/jane.example --installation 12345 \
  --origin https://jane.example --worker jane --workers-host account.workers.dev

# Let someone in, and onto a site
bun run people invite jane@family.example --name "Jane Doe" --site jane

# They lost their phone
bun run people invite jane@family.example --forget-devices

# Take someone off one site, or out of the editor
bun run people remove jane@family.example --site jane
bun run people remove jane@family.example

bun run people list
```

`invite` prints a link to send them. It works once, within a week, and makes one
passkey. Most phones and computers copy a passkey to the person's other devices. For
one that doesn't, invite them again.

Commits are in the name and email you give, so use an email they don't mind having
in the repository's history.

Publishing goes straight to the live site. For a site that needs a review first, add
`--publish review`. If the live branch isn't `master`, add `--branch <name>`.

## Security

- **Sign-in with Cloudflare Access.** Every request has to carry a Cloudflare Access token, and the
  editor checks its signature, its issuer, and that it was made for this
  application. Until `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are set, it
  refuses everyone. `REQUIRE_ACCESS=false` turns that off, for running the editor
  on your own computer, and a red banner says so.
- **Sign-in with passkeys.** Nobody can sign up, and there are no passwords. The
  only way to make a passkey is a link from `bun run people invite`, even for
  someone who is signed in. The database keeps only a hash of each link's token,
  which is after the `#`, so it isn't in any server's logs. Whoever opens the link
  first gets in, so send it privately. Removing someone, or taking them off a site,
  works on their next request.
- **What it can write.** A draft gets built, so someone who could change code could
  run it in the build. `editable` is always read from the live branch, never from
  a draft, so nobody can add to it by editing it.
- **What the App can do.** Each request to GitHub uses a token for the one
  repository, limited to its contents and pull requests.
- **Other sites** can't make changes with your sign-in: changes have to be sent as
  JSON, which a browser won't do across sites without permission. They can't put
  the editor in a frame either.

## How it's put together

| Where             | What                                                                    |
| ----------------- | ----------------------------------------------------------------------- |
| `src/worker.ts`   | The Worker: who you are, which site, then the action                    |
| `src/index.ts`    | The Worker's setup for one site                                         |
| `src/shared.ts`   | The Worker's setup for many                                             |
| `src/api.ts`      | Every action: list, open, save, create, rename, publish, and so on      |
| `src/sites.ts`    | What a site is, and the one that comes from variables                   |
| `src/db/`         | The shared editor's database: its tables, sites, and people             |
| `src/signin/`     | Who is asking: Cloudflare Access, or passkeys (better-auth)             |
| `src/publish/`    | How a draft goes live: a pull request, or straight there                |
| `migrations/`     | The database's tables as SQL, which `bun run db:generate` writes        |
| `src/git/`        | GitHub, and how branches are named                                      |
| `src/settings.ts` | `webpress.editor.json`                                                  |
| `src/content/`    | Rules about content, with no network: addresses, redirects, new files   |
| `web/`            | The page itself, in React                                               |
| `tests/`          | The editor in a real browser, against its real Worker and a fake GitHub |

`signin/` and `publish/` are the places to add another way of doing things without
touching the rest.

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

To work on the shared editor, set `EDITOR_URL=http://localhost:9998`,
`AUTH_SECRET`, `GH_APP_ID`, and `GH_PRIVATE_KEY` in `.dev.vars` instead. Then:

```sh
bunx wrangler d1 migrations apply DB --local --config wrangler.shared.jsonc
bun run people site … --local
bun run people invite … --local   # with http://localhost:9998 in the link
bunx wrangler dev --config wrangler.shared.jsonc --infer-origin-from-routes=false
```

## License

[GNU AGPL, version 3 only](LICENSE), unlike the rest of the repo, which is MIT.
See [License](../README.md#license) in the main README. The AGPL entitles the
people who use an editor to its source, so its page links to it: if you change the
editor, point `SOURCE_URL` in `web/app.tsx` at your version.
