# Contributing to guideline-manage

Issues and pull requests are welcome.
This page explains how to run the code, how the repository is laid out, how documentation is kept, and how releases are made.

## Development

You need Node 24 or later, pnpm and Docker. The server tests run on PostgreSQL.

```bash
pnpm install
node cli/bin/guideline.js apply          # composes AGENTS.md and the other agent files (git-ignored) from .guideline/ and .ruler/
pnpm test                                # all tests, with GUIDELINE_LANG=ko
node scripts/test.js server/test/api.test.js   # some of them
node cli/bin/guideline.js help
pnpm build:ui                            # type check and bundle the web pages. Run it again after changing server/ui
AUTH_SECRET=$(openssl rand -base64 32) SECRET_ENCRYPTION_KEYS=k1:$(openssl rand -base64 32) PUBLIC_URL=http://localhost:3000 DATABASE_URL=postgres://postgres:guideline@127.0.0.1:54329/guideline GUIDELINE_DATA_DIR=./.data node server/bin/guideline-server.js   # server. First run it with migrate, and docker compose -f docker/dev/compose.yaml up -d --wait
```

- Use pnpm. Do not create `package-lock.json`.
- `scripts/test.js` starts one throwaway PostgreSQL container for a run and gives every test its own database. Set `TEST_DATABASE_URL` to a superuser's address to use a server you already have.
- `package.json` has no `prepare` script, so `pnpm install` does not compose the agent files: this repository is the CLI itself. Run the `apply` line above after a clone and after changing `.ruler/` or `.guideline/`. Orca worktrees run it from `orca.yaml`.
- The CLI has no runtime dependencies. Keep it that way. The server's are in `server/package.json`, a separate workspace package that is not published. The server reads `cli/src`; `cli/src` never reads the server (`cli/test/package.test.js`). `server/ui` is another package, and its build bundles React and `@develma/ui`.
- New server files are TypeScript, run by Node without a build step. `cli/src` stays JavaScript: Node does not run `.ts` files inside `node_modules`.
- Every user-facing string goes through `t()` with a key in `locales/en/messages.json` (canonical). Add the Korean text to `locales/ko/messages.json` too.

## Layout

| Path | Contents |
| --- | --- |
| `cli/` | The `guideline` command. `cli/src/i18n.js` reads the language setting and language packs |
| `locales/` | Language packs: `en` (canonical) and `ko`. `messages.json` strings and `templates/` long texts (management guideline, authoring rules, seed skills, llms.txt, new-file templates) |
| `server/` | The guideline server. `server/src/` server code (`web/` admin pages), `server/static/` logo, favicons and the rules the web pages bundle, `server/Dockerfile`. Not part of the npm package |
| `server/ui/` | The web pages in React, built into `server/ui/dist/` (git-ignored). See [Web pages](#web-pages) |
| `compose.yaml` | Guideline server deployment with Docker Compose. Environment variables in `.env.example` |
| `.github/workflows/` | CI (tests) and release (npm publish) |
| `docs/manual/` | User documentation. English in `docs/manual/en/`, Korean in `docs/manual/ko/`, images in `docs/manual/images/` |
| `CHANGELOG.md` | Changes per version |

## Server data

- PostgreSQL holds the data. `server/src/pg/migrations/` has the schema: `migrate` applies it, `serve` only checks it. A released migration is never edited; add a new file.
- A release that changes the database must change the service `backup` in `compose.yaml` too: the name of its file, its check of the database and its texts. An update of a `@sillplate` package can bring a migration as well. `server/test/backup-step.test.js` fails until you add the release to its list and change `compose.yaml`. Without the change, the upgrade runs without a backup and says nothing.
- The tables of accounts come from `@sillplate/auth`. The two that 0.36 added (`server/src/accounts/tables.ts`) are not a Kysely migration, because 0.35 stops at a migration it does not know.
- Every row belongs to an organization. `Tenant.run` (`server/src/pg/tenant.ts`) opens a transaction that sees one organization's rows, and row-level security enforces it. The server's login has no access outside it. Today there is one organization, `default`.
- `server/src/pg/repo/` has the queries. A function that changes revisions, proposals or tokens takes the organization's lock before it reads. Do not wait for anything else inside `run`: it holds a database connection.
- `server/src/sqlite-file/` reads and writes the `guideline.db` format. It is what 0.34 and older used as their database, and what backups are. Changing a table means changing `tables.ts` too.

## Web pages

The admin pages and the pick form are React and `@develma/ui` (`server/ui/`).

- The server renders each page to HTML and the browser takes it over (`server/src/web/ui.js`). Links and forms work without JavaScript, except file upload and the pick form. `server/test/no-script.test.js` checks this.
- `pnpm test` builds the pages first. Check pages by role and name with `server/test/page.js`, not by tag or class.
- Data passed to a page is sent to the browser. Pick the fields one by one.

## Icons

The favicons and app icons in `server/static/` come from [mintage-stamp](https://github.com/jang2162/mintage-stamp), which draws them from `server/static/favicon.svg` and `server/static/app-icon-square.svg`. Do not edit the generated files. Change a source, then:

```bash
pnpm exec mintage sync     # needs MINTAGE_TOKEN or mintage login
pnpm exec mintage status   # exits with 0 when everything is up to date
```

Commit the sources, the generated files and `mintage-lock.json` together.
Builds, tests and CI only read the committed files. Do not call `sync` from them: a release must not depend on that server.
From `server/static/favicon/` the server uses `favicon.ico` and `favicon-96x96.png` only. The bundle's own manifest has a placeholder name, so `server/static/app.webmanifest` is written by hand.

## Screen captures

The web pages are uploaded to Capturebound (`.capturebound.json`) for feedback. Handle feedback with the `capturebound` skill.

```bash
pnpm exec playwright install chromium                 # once
pnpm captures                                         # builds the pages and writes temp/captures/
pnpm exec capturebound push temp/captures --dry-run   # check the screen keys
pnpm exec capturebound push temp/captures             # needs capturebound login, once per computer
```

- Add a page to `SHOTS` in `server/test/captures.js` and its name to `capturebound.yaml`. Do not change a key after the first upload: it becomes a new screen, and the feedback stays with the old one.
- **An uploaded capture cannot be deleted.** Use only the made-up data in that file, never pages of a real server. Look at the images before you upload.
- The same code must give the same images. After adding a page or data, run it twice and compare the files. Fonts differ between systems, so take captures on macOS only.
- Next to each image there is a web capture: the same page as one `.html` file without scripts. It can hold text that the image does not show. `--dry-run` lists that text; show the list to the owner before the first upload of a page.
- After updating `capturebound-mcp`, copy its skill again: `cp node_modules/capturebound-mcp/skill/SKILL.md .ruler/skills/capturebound/`.

## Documentation

- English is the source. `README.ko.md` and `docs/manual/ko/` are translations with the same file names, structure and section order.
- Change the Korean copy in the same pull request as the English one. If you cannot, open an issue with the `translation` label.
- Each translation starts with `<!-- source: <source path> @ v<version> -->`. The version is the release the translation matches; the release steps below raise it.
- Record user-visible changes under `Unreleased` in `CHANGELOG.md`.
- `CHANGELOG.md` and `CONTRIBUTING.md` are English only.

## Versioning

- Command behavior or skill procedures change: minor
- Anything else: patch

Until `1.0.0`, breaking changes also bump the minor version.

## Releases

GitHub Actions publishes to npm. Do not run `pnpm publish` locally.
A pushed tag starts the release, and a published version cannot be taken back, so push the tag only after CI and a dry run of the release passed on `main`.

1. Raise the version without a commit or a tag.

   ```bash
   pnpm version minor --no-git-tag-version    # or patch, major
   ```

2. In `CHANGELOG.md`, move the `Unreleased` entries under the new version.
3. Set the `<!-- source: … @ v<version> -->` line to the new version in every translation whose English source changed since the last release.
4. Run `pnpm test`, then commit these files together with the version as the message.
5. Push `main` without a tag.

   ```bash
   git push origin main
   ```

6. Wait until CI is green for that commit.

   ```bash
   gh run list --workflow ci.yml --commit "$(git rev-parse HEAD)"
   ```

7. Run the release workflow by hand and wait until it passes. A manual run never publishes: it runs the `pack` and `dry-run` jobs.

   ```bash
   gh workflow run release.yml --ref main
   gh run list --workflow release.yml --event workflow_dispatch --commit "$(git rev-parse HEAD)"
   gh run watch <run-id> --exit-status
   ```

   If it fails, do not tag. Fix `main` and start again from step 5.

8. Tag that commit and push that one tag.

   ```bash
   git tag v<version>
   git push origin v<version>
   ```

9. When the release workflow has finished, check that `npm view guideline-manage@<version> version` prints the version. The registry can take a few minutes.

If the run fails before anything is published, delete the tag, fix `main` and tag again. If the version is already on npm, release a new version instead.

A `v<major>.<minor>.<patch>` or `v<major>.<minor>.<patch>-rc.<n>` tag runs `.github/workflows/release.yml`.

1. The `pack` job refuses a tag that differs from `package.json` or whose commit is not on `main`. Then it makes the tarball; `prepack` runs `pnpm test`. The run summary shows the version, the npm tag and whether it publishes.
2. The `publish` job uploads that tarball with provenance. Only this job can publish, and it runs no repository code. An `-rc` version goes to the npm tag `next`, not `latest`.

It uses npm Trusted Publishing, so no token is stored: the npm package trusts `jang2162/guideline-manage` and `release.yml`.
Pull requests and pushes to main run only the tests (`ci.yml`).
Pull requests that change `release.yml` or `package.json`, and manual runs of the release workflow, run the `pack` job, list the files that would be published and end in the `dry-run` job (`npm publish --dry-run`). They never publish.
The workflows read the Node version from `mise.toml`.
To update an action in a workflow, change its commit SHA and the version comment together.
