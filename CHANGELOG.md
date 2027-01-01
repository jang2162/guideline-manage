# Changelog

Notable changes to guideline-manage, newest first.
Until `1.0.0`, breaking changes bump the minor version (see [CONTRIBUTING.md](CONTRIBUTING.md#versioning)).
Manual steps for upgrading are in [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md).

## Unreleased

## 0.36.0 - 2027-01-01

**Before you upgrade the server, add `AUTH_SECRET` and `SECRET_ENCRYPTION_KEYS` to its settings and keep `GUIDELINE_ADMIN_TOKEN`.** See [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#from-035-or-older-accounts-replace-the-admin-token), also for going back.

### Changed

- **People log in to the web with an account.** A new server prints a link for its first setup in the log and shows no guidelines until that is done. On an upgraded server, the admin token creates the first account.
- **The admin token is a setting no more.** Its value keeps working as a token for 90 days after the upgrade; the Tokens page shows the day and the last use. It no longer logs in to the web or approves CLI logins. Issued tokens do not change.
- **A new server asks whether visitors can read without a login**, with **Block** selected. Upgraded servers stay as they were. `GUIDELINE_PUBLIC_READ` still decides when it is set.
- **`TRUST_PROXY` replaces `GUIDELINE_TRUST_PROXY`** and takes the addresses of the proxy instead of `1`. The old name is not read; the server says so in its log.
- **`guideline login` shows a code**, and the web page that approves it shows the same one with the device, the scope and the account. It can also be denied. Older CLIs still log in.
- **Revisions and proposals carry the name of the account** instead of `admin`. Without a login, the history shows only `admin` or `token`.
- **Errors in the server's log and in the output of its commands leave out row values.** PostgreSQL puts them into some of its messages. The error code and the names of the table, column and constraint stay, so a log rule that reads `err.detail` or `err.message` should read `err.code` and `err.constraint`.
- **`/favicon.ico` is an ICO file with 16, 32 and 48px**, and a web app manifest gives the home screen icon its name. The mark looks the same.
- **The usage page and the authoring rules use `example.com` addresses in their examples.**

### Added

- **A second factor**: authenticator apps, passkeys and recovery codes. You can require it from everyone.
- **`guideline-server setup key` and `guideline-server admin …`**: a new setup link, more admins, recovery links and how people log in.
- **`guideline-server secrets renew`** moves authenticator apps to a new encryption key. Run it before you remove an old key from `SECRET_ENCRYPTION_KEYS`; it fails while an app still needs the old one.
- **A backup before an upgrade.** `docker compose up` saves the database before a release changes it, and does not start the upgrade if that fails. Deploy tools should ignore the service `backup` when it has ended, like `migrate` and `grant`.
- **Wrong passwords are limited** per account and per address. A browser that has logged in before is counted on its own, so others cannot lock you out.

## 0.35.0

### Changed

- **The server keeps its data in PostgreSQL.** `compose.yaml` starts it; add `POSTGRES_PASSWORD` to the settings. The first start moves `guideline.db`, compares everything with the original and keeps the file. Revision numbers and hashes stay the same, and CLI 0.24 and later work as before. See [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#from-034-or-older-the-data-moves-to-postgresql), also for going back.
- **Backups are restored with a command:** `docker compose run --rm migrate restore <file>`. The backup files keep their format.
- **Without Docker the server needs `DATABASE_URL`** and a `guideline-server migrate` before it starts.
- **Saves that arrive together no longer mix.** Accepting a proposal is one step: it is saved with its revision, or not at all.
- **The server answers 503 with `Retry-After`** when it cannot reach its database.
- **On phones the file list of a stack, a skill and a proposal starts closed**, so the page itself shows first. A button above the page opens it. Without JavaScript the list stays open.
- **A few Korean CLI messages use the standard terms:** 인수 for arguments, and 사용할 수 있는 옵션 in the unknown option error.

### Added

- **`scripts/preflight.sh`** checks a new version, your settings and your override file while the old server is still running.
- **`guideline-server migrate`, `backup`, `restore` and `sqlite check`.**

### Fixed

- **Signing out lasts after the server restarts.**
- **Rejecting a proposal and removing a file from one ask first,** because neither can be undone. Enter in the reason field no longer rejects: Safari sent the form when Enter only finished a Korean word.
- **iPhones no longer zoom in when you tap the search field below a stack.** Its text is 16px on touch devices.
- **The pick form on phones** leaves a gap between a card's buttons and its description.

## 0.34.0

### Changed

- **Five server settings are renamed; the old names are not read.** `ADMIN_TOKEN`, `PUBLIC_READ`, `TRUST_PROXY`, `BACKUP_KEEP` and `DATA_DIR` now start with `GUIDELINE_`. Keep the values. `docker compose up` stops with the new name before it touches a running server. A name written in your override file is found only when the new server starts, so look there first; the server runs if the new name has the same value. See [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#from-033-or-older-renamed-settings).
- **The server checks every setting at once** and lists all the wrong ones. `guideline-server config check` prints the final values.
- **Organization data has new API addresses, `/api/v1/orgs/default/…`.** The old ones keep their answers until 1.0.0 and carry a `Deprecation` header. The CLI uses the new ones when the server has them, so the CLI and the server can be upgraded in any order. On the new addresses errors are `application/problem+json` and lists are `{ data, nextCursor }`. See [Server API](docs/manual/en/reference.md#server-api).
- **History read without signing in no longer names the token that saved a revision.** It shows `token`. Signed-in readers see the name as before.
- **Server logs are JSON lines.**
- **The server has npm dependencies.** The image contains them. Without Docker, run `pnpm install && pnpm build:ui` before you start the server. The CLI still has none.

### Added

- **`/health`, `/ready` and `/api/config`** on the server, and an `X-Request-Id` header on every answer.

### Fixed

- **Signing out ends the session on the server**, not only in the browser.
- **The server finishes the requests in progress before it stops.**

## 0.33.1

### Changed

- **Pick forms have limits on their number and size.** The server answers 429 with a message beyond them; the CLI shows it. Ordinary use stays far below. See [CLI login and forms](docs/manual/en/reference.md#cli-login-and-forms). Redeploy the server to get it.
- **A finished form keeps only its status and result.** The server also cleans up forms every minute, not only when a new one is created.
- **Automatic backups leave out pick forms.**

### Fixed

- **The server stops reading a request body soon after it passes the size limit.**

## 0.33.0

### Removed

- **The previous web pages (`WEB_UI=classic`) are gone.** The `WEB_UI` setting is no longer used and can be deleted; a server that still has it logs that once and starts. If the new pages cause trouble, go back to 0.32.1: the DB schema is the same. See [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#from-032-or-older-the-previous-web-pages-are-gone).

### Changed

- **The web pages and the pick form say less, in full sentences and with one word per thing.** Stack cards show one line of text and keep a badge only for warnings. The numbers above the stack list, counts of 0 and hints that repeated the page are gone. Rename and delete moved to the bottom of a file's page. An error page starts with what went wrong and puts the code last. The Korean pages show Korean names for `always` and `reference`; the values in files are unchanged. Redeploy the server to get it.
- **The Korean messages of the CLI and the server use the same style and terms as the web pages.** `guideline status` now says which blocks you turned on and off instead of "added" and "removed" ones in Korean. Commands, options, `--json` keys and values, and exit codes are the same. The seed skills quote the new messages; see [the warning for servers started before 0.33](docs/manual/en/how-to/upgrade.md#update-the-seed-on-a-running-server).
- **A file's history restores an earlier version; a revision page reverts a revision.** The two had the same name. Versions with the current content are not offered.

### Fixed

- **Times on the web are in your time zone.** They were in UTC without saying so. The tooltip shows the seconds and the zone. A browser without scripts shows UTC and says so.
- **`guideline proposals` shows dates in your computer's time zone.** They were in UTC without saying so. `--json` still prints UTC.
- **Checking a file for warnings lists only the warnings of its block,** and separately the ones the change adds to other blocks. It used to list the warnings of every block.
- **A new file offers only the templates that fit its block.** A stack no longer offers the skill, subagent and MCP templates.
- **The file button of the block settings is in the server's language.** It used the browser's.
- **The login page of a private server no longer links to the list,** which only led back to the login page.
- **The message field of the file editor is marked as required,** and the agent choice of a new project has a visible name.

## 0.32.1

### Fixed

- **After login, you only go to pages of this server.** Any other address in the login link opens the list instead. The previous pages (`WEB_UI=classic`) are fixed too. Redeploy the server to get it.

## 0.32.0

### Changed

- **The web pages and the pick form have a new look.** They are built with React and `@develma/ui`. Menus, tables and the form's steps fit a 390px screen. Addresses, the API and the CLI are the same. Set `WEB_UI=classic` to go back to the previous pages; it will be removed in a later version. Redeploy the server to get it.
- **Building the server image now downloads packages from npm.** A separate build stage installs and bundles the web pages, so the machine that builds the image needs access to the npm registry. The running image still has no `node_modules`. Without Docker, run `pnpm install && pnpm build:ui` before starting the server. See [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#from-031-or-older-new-web-pages).

### Fixed

- **Removing a skill, subagent or MCP server in the pick form also removes a bundle stack it brought in.** A stack that only holds child stacks stayed selected, although the form said it was released. Redeploy the server to get it.
- **Double-clicking the last Next in the pick form no longer submits it.** The submit button appears where Next was, so the second click sent the form without showing the confirm step. Redeploy the server to get it.
- **Finishing or cancelling Korean input in the block search no longer opens a block or clears the text.** Safari sends the Enter or Escape that ends the composition as an ordinary key. The previous pages (`WEB_UI=classic`) had this in every browser. Redeploy the server to get it.

## 0.31.0

### Added

- **The web has the Guideline logo.** Every page has a favicon (and an Apple touch icon), the top bar starts with the mark as a link to the list, and the login, CLI login and error pages show the logo. Both follow the light and dark theme. `/favicon.ico` now answers too, so plain-text pages such as `/llms.txt` get the icon. Redeploy the server to get it.

- **`/llms.txt` lists the rest of the read API:** the file tree (`GET /api/v1/tree`) and the revisions (`GET /api/v1/revisions`, `GET /api/v1/revisions/<number>`). The endpoints are not new. Redeploy the server to get it.

### Changed

- **The web uses the logo's purple instead of green** for buttons, links, the selected tab and items, checkboxes and the focus ring, in light and dark mode. Added lines and counts in diffs, the "New" label and success messages stay green. Button text in dark mode now has 4.5:1 contrast or more (it was 3.4:1), and the outlines of buttons and input boxes 3:1 or more. Redeploy the server to get it.

### Fixed

- **A disabled button looks disabled.** **Accept** on a proposal that has conflicts looked like it could be pressed.
- **The reason is shown when ruler cannot be started.** When the `ruler` program exists but cannot run (for example, it is not executable), `pick`, `update` and `apply` now print the reason to stderr. Before, only the `ruler-apply` to-do was left.

## 0.30.0

### Fixed

- **`pick --recommend` can remove a block gone from the source.** A `remove` key that the source no longer has but the project still lists in `items` of `guideline.json` (the block of a `removed-upstream` to-do) is accepted instead of stopping with "Recommended blocks not in the source". With `--yes` the block leaves `items` (and `required`, since a gone block cannot be received) and its copies are deleted, so a renamed stack can be cleaned up without the form. Without `--yes` the form opens with that row unchecked; redeploy the server for the form side. Other keys not in the source still exit with code 2.

### Changed

- **The pick form's Guidelines, MCP, Subagents and Skills steps are a board.** The left column holds the blocks not chosen; the right column holds **Fixed** on top and **Default** below. Move a card with its buttons (**Default →**, **Fixed →**, **← Remove**, **To default ↓**, **To fixed ↑**) or drag it to another column. Category buttons and a new search box filter only the left column, which counts "shown/total" when some are hidden. A stack is one card without file names, summed up as "n guideline files · setup doc", with **New** when you would receive it for the first time; child stacks carry "under <parent>". **update**, **overwrite** and **show diff** work per block: one **update** or **overwrite** checkbox on the card covers the block's changed files, shows a partial state with "on/total" when they differ, and **Choose per file** opens the changed files by name to choose each one. Items gone from the source are listed below the board with a checkbox, as before. The form is served by the server, so redeploy it to get the board.

## 0.29.0

### Added

- **Agents given only the server's address find `/llms.txt`.** Every web page starts its body with a small line pointing to `/llms.txt` and links it as `rel="alternate"` in its `<head>`. `GET /` sends a `Link` header to it, and returns the `/llms.txt` text instead of the list when the request prefers `text/markdown` or `text/plain` over `text/html` in its `Accept` header: a higher `q`, or the same `q` with `text/markdown` or `text/plain` written out before `text/html`, as in Claude Code's `text/markdown, text/html, */*`. Browsers (`text/html` first) and `*/*` still get the list. This works without login on a private server too.

## 0.28.0

### Changed

- **The pick form offers Not used · Default · Fixed per block.** The block checkbox and its separate **Required** checkbox become one choice of three, on stack rows and on MCP server, subagent and skill rows. Step tabs count "fixed n · default n", and **Review** groups the chosen blocks by Fixed and Default. A form made by a CLI that does not send `required` has the Fixed choice turned off.
- **The personal form turns blocks On or Off.** Fixed blocks (and the stacks that hold one) are locked at the top; every other block has an On/Off switch. Blocks the project gets carry **Default** and start on; the role form marks blocks added by your common selection **My common choice** (needs the 0.28 CLI, which sends the project's own choice with the role form). **Review** shows how many blocks you receive and what you turned on and off.
- **The two forms have their own titles:** "Project guidelines" for `guideline pick` and "Guidelines on this machine" for `guideline pick --local` (with "— role <name>" for a role). The personal form's subtitle says it is saved on this machine only and committed files do not change.
- **"Required" is now called "Fixed"** in the CLI, the server's web, `llms.txt`, the `guideline-sync` skill and the manual. Only the names changed: `guideline.json` (`required`), `local.json` (`add`/`remove`) and the form API are the same, so older CLIs and servers keep working with new ones. Servers started before 0.28 keep the old `guideline-sync` wording until you update the seed ([upgrade](docs/manual/en/how-to/upgrade.md#update-the-seed-on-a-running-server)).

## 0.27.0

### Added

- **`guideline agents`:** shows a project's coding agents, and `guideline agents add <name>…` / `guideline agents remove <name>…` (claude, codex, opencode) change them without the form or the server. It changes `agents` in `guideline.json` and the `default_agents` line of `.ruler/ruler.project.toml` together, then applies. Before, an existing project had no way to change its agents: the pick form shows the agent checkboxes only for a new project, and editing `guideline.json` by hand left `default_agents`, which ruler follows, unchanged. In a monorepo unit without its own `ruler.project.toml`, it changes only that unit's `guideline.json`, because ruler follows the git root's `default_agents`.
- **`agents-mismatch` and `agents-unreadable` to-dos:** `guideline status` reports, without the server, when `agents` in `guideline.json` and `default_agents` in `ruler.project.toml` differ (names other than claude, codex and opencode are left out), and when `default_agents` is an array over several lines that the CLI cannot read. The management guideline, `/llms.txt` and the `guideline-sync` skill now point agents to `guideline agents`; servers started before 0.27 need the skill rows copied by hand (see "Update the seed on a running server" in the upgrade guide).

## 0.26.1

### Fixed

- **Section titles written with `## `:** a project override's first line (``Overrides: `<stack>/<file>` "## <title>"``) and a cell of a stack README's override table now find the section when the title starts with `## `, as the old `<## section title>` placeholder suggested. Before, the CLI reported an `override-target` to-do (or a bad table row) for a section that exists, and the composed `AGENTS.md` kept the original section next to the override, so the two contradicting rules were both injected. The placeholder in the management guideline, `/llms.txt` and the error messages is now `<section title>`, with "copy the title after `## ` exactly".

## 0.26.0

### Added

- **`guideline pick --recommend <file|-> --yes`:** applies an agent's recommendation without the form, for choices nobody needs to review. No form is created and no browser opens. It applies what the form would have opened with checked: the source's blocks in `guideline.json`, plus the recommended additions, the blocks they need (`requires`) and their ancestor stacks, minus the recommended removals (a removed stack takes its chosen child stacks, and the blocks checked only because of it, with it). Required marks and agents stay as they are. Files edited in the project are not overwritten (`skipped` to-do, as `update` without `--force`), a removed block's edited copy stays with a `leftover` to-do, files in `.guideline/` that the source lacks stay, and blocked items stay blocked. It prints the same report as a submitted pick (`--json` too). Exit code 2, with nothing written, when the working tree has uncommitted changes or the project is not in a git repository, for a recommended removal of a Required block or a stack that holds one, without `--recommend`, and with `--new`. `pick --local --yes` (also with `--role`) saves what the personal form would have opened with checked, never as machine defaults. Works with any server.
- **Recommended removals in the project form:** `pick --recommend` takes `{"add": {…}, "remove": {…}}` without `--local` too (a plain object is still add). A key both added and removed, or an addition inside a stack recommended for removal (adding `rules/a/b` while removing `rules/a`), exits with code 2, in the project and the personal form (`--local`) alike, with or without `--yes`. All recommendation checks (also a key not in the source and a Required removal) now run before anything is written, so a project in the old layout is no longer moved when the recommendation is refused. A 0.26 server opens the form with the removed blocks unchecked and marked **Agent removal**; an older server shows only the additions. The form API takes `recommendRemove` (block key → reason) next to `recommend`, and `/forms/<id>/data` returns it.
- **⚠️ Servers already running:** the `guideline-sync` skill is a seed written only when a server first starts. On an existing server, copy its `--yes` and removal sentences on the web (see [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#update-the-seed-on-a-running-server)). `llms.txt` is rebuilt per request and changes right away. Redeploy the server together with the CLI to get recommended removals in the form: the form's `/static/selection.js` and `/static/forms.js` changed.

## 0.25.0

### Added

- **Personal roles (composition):** a worktree can have a role, named in `<this worktree's git dir>/guideline/role`. `apply`, `update`, `pick`, `pick --local` and `status` compose three layers: the project's choice, the common personal selection, then that role's additions and removals from `local.json`. Each worktree composes its own role, so worktrees with different roles get different generated files while the committed files and `git status` stay the same. A worktree without a role composes exactly as before. The personal copies keep the additions of every role, whichever worktree runs `update`. `status` prints a "Role — …" line and per-role "added …" and "removed …" lines next to the personal scope lines, and `status --json` has `personal.role` (`name`, `defined`, `added`, `removed`, `ignored`; `null` without a role); `personal.added`, `removed` and `ignored` keep the common layer. The management guideline's personal section shows the role and its additions and removals. A role removal of a Required block also gives `personal-ignored`.
- **New to-do kinds:** `role-missing` (the worktree's role is defined in no unit, so only the common personal selection is used; a role missing only in some units of a monorepo is a `status` line instead) and `role-bad` (the role file does not hold a valid role name, so the worktree is composed without a role). Both have `scope: "personal"`.
- **`guideline role`:** prints this worktree's role and the roles each unit defines (`--json`: `{ role, bad, units: [{ unit, roles }] }`, the git root is `.`). `guideline role use <name>` sets the worktree's role and applies from the git root, like `guideline apply` there, whichever unit you run it in; the role must be defined in at least one unit of the worktree (exit code 2 otherwise, and for a name that breaks the naming rule). MCP servers and skills only the previous role added are removed from the agent settings. `guideline role use --none` clears the role the same way. When applying fails before anything is written, the role is set back and the message names it; when part of applying fails after files were written (a unit below the root, for example), the role stays and the message says to fix it and run `guideline apply`. `guideline role remove <name>` deletes the role's definition from this unit's `local.json` without applying; when it is this worktree's role you get an `apply` to-do. Committed files never change.
- **`guideline pick --local --role <name>`:** chooses a personal role's layer in the personal form, one form per source, and creates the role when it does not exist yet. The form's project column shows the project's choice plus your common personal selection (what the role sits on), labelled "project + my common selection get it", and the form's subtitle names the role on a server with this change (older servers ignore the field and show the plain personal form). Pre-checked: the role's current definition, otherwise that server's saved defaults for the role, otherwise nothing. The result goes to `roles.<name>` in `local.json` and never changes the common selection; **Save this selection as my default** stores it under `roles.<name>` of that server in `defaults.json`. The personal copies are fetched even when this worktree uses another role. The role sits on the common selection's result as the form shows it, so a stack received only because your common selection added a block below it stays when the role removes only that block (remove the stack itself in the role form to drop it), and the role follows when the common selection changes later. A name that breaks the naming rule, or `--role` without `--local`, exits with code 2.

### Changed

- **`local.json` and `defaults.json` are now version 2.** `local.json` gains `roles` (each personal role's layer) and `defaults.json` gains `roles` under each server (each role's defaults). This CLI writes version 2 whenever it writes them (`pick --local`, `guideline role remove`, saving machine defaults) and still reads version 1. A 0.24.0 CLI cannot read version 2: its `apply`, `update` and `status` compose from the project's choice only with a `local-bad` to-do, and its `pick --local` stops with exit code 1. Upgrade the CLI everywhere a clone's worktrees, or a machine's projects, are used.

## 0.24.0

### Added

- **`guideline apply`:** composes the generated agent files from `.guideline/` and `.ruler/ruler.project.toml` without the server, updates the `.gitignore` block and runs `ruler apply` at the git root. Use it after a clone, in a new worktree and from `prepare`. `pick`, `pick --local` and `update` compose the same way at their end, and at the git root they compose the units below it too, before ruler runs. Exit code 2 when nothing was received yet or the project is still in the old layout. A `CLAUDE.md` that ruler wrote for every agent because `.ruler/ruler.toml` was missing is deleted and reported (kept and reported when a `default_agents` list over several lines makes it unclear). At the git root of a monorepo it also composes every unit below it that git tracks (a directory with a committed `guideline-lock.json`), then runs ruler once, so one `apply` (or the root's `prepare`) after a clone fills every unit; this works when the root is not a guideline project too. A unit still in the old layout is skipped with a `unit-update` to-do. A unit whose generated files cannot all be written names the unit in the error and gets a `unit-write-failed` to-do (exit code 1). At a git root that is not a guideline project, `nested` is read only from the root's `.ruler/ruler.toml`; without that file you get `root-ruler-toml`, not `nested-off`.
- **New to-do kinds:** `apply`, `root-apply`, `unit-update`, `unit-problem`, `unit-write-failed`, `root-ruler-toml`, `no-copy`, `override-unchosen`, `mcp-conflict`, `untracked`, `stray-ruler-output`, `migrated`, `manifest-v3`, `prepare`, `prepare-manual`, `dev-dependency` and `apply-hook`. `subagents-off` now means a subagent copy exists but was not composed. `status` reports `apply`, `dev-dependency`, `prepare-manual`, `no-copy`, `override-unchosen`, `mcp-conflict` and `blocked`, and `update` repeats `dev-dependency` and `prepare-manual`, until they are fixed. `/llms.txt`, the `guideline-sync` skill and the manual describe them.
- **Personal scope: `guideline pick --local`.** One worker adds blocks to the project's choice, or removes blocks from it, for themselves only, in a personal form (**As project**, **Add**, **Remove** per block). The personal selection (`local.json`) and the personal copies are kept in git's common directory (`<git common dir>/guideline/units/<unit key>/`), shared by the worktrees of a clone and never committed. `guideline.json`, `guideline-lock.json`, `.guideline/` and the `.gitignore` block do not change; generated files that only the personal scope adds are listed in `<git common dir>/info/exclude`, in a block per unit and worktree. `update` updates the personal copies with the project, `apply` composes them without the server, and `propose` never sends them. The personal copies hold every block in `local.json`, also blocks one branch's project already picks, so `update` in a worktree on another branch never deletes them; a copy goes only when its addition leaves `local.json`, and a personal block without a copy gives a `no-copy` to-do with `scope: "personal"`. When a personal selection changes which MCP servers, skills or subagents ruler writes, the CLI runs ruler once more in a temporary folder with the project's choice alone so the committed `.gitignore` keeps that ruler block, lists the settings files only the personal scope creates in `info/exclude`, and removes from the claude, codex and opencode settings the servers, skills and subagents the selection removes (ruler itself leaves them). It does not touch other agents' settings, or ruler's `.bak` backups of those or of settings files put there by hand, and gives a `ruler-leftover` to-do instead. `--recommend` takes `{"add": {…}, "remove": {…}}` with `--local`. Needs git 2.31 or later (exit code 2 otherwise) and a 0.24 server (exit code 1, "This server does not know the personal form"). See [Use guidelines only on your machine](docs/manual/en/how-to/use-guidelines-only-on-your-machine.md).
- **Required blocks:** the project pick form has a **Required** checkbox on chosen blocks, saved as `required` of the source in `guideline.json`. Nobody can remove a Required block, or a stack that holds one, in a personal selection; an earlier removal is ignored with a `personal-ignored` to-do. `pick` drops a Required mark when you uncheck the block.
- **Machine defaults:** **Save this selection as my default** in the personal form stores the selection per server address in `defaults.json` in the CLI's config folder (`$XDG_CONFIG_HOME/guideline/` or `~/.config/guideline/`). It only pre-checks the personal form where you have no personal selection yet; `update` and `apply` never read it. The last run that saves defaults sets them for that server; several sources of one server in the same run are merged.
- **Personal to-dos:** `setup-personal` (set up a personal stack without changing committed files, and tell the user about a step that would), `personal-ignored`, `personal-shadowed`, `personal-revision`, `personal-sync`, `local-bad` and `ruler-leftover`. To-dos from the personal copies carry `scope: "personal"`, and `removed-upstream` for a personal block says to remove it with `pick --local`. `status` prints "Personal scope — added …" and "removed …" lines, and `status --json` has `personal` (`added`, `removed`, `ignored`, `shadowed`, `items`; `null` outside git or when `local.json` cannot be read).
- **New `override-target` to-do in every project:** `apply`, `pick`, `update` and `status` report an override whose target file or section is not in the composed copies. It shows up in projects without a personal scope too.
- **Forms API:** `POST /api/v1/forms` returns `modes: ["project", "personal"]` and takes `mode: "personal"` for the personal form.
- **Child stacks:** a folder inside a stack folder with its own guideline files is a child stack (`rules/browser/browseros-neo/`, stack `browser/browseros-neo`, block key `rules/browser/browseros-neo`, project folder `.ruler/browser/browseros-neo/`). Only the files directly in a folder belong to that stack. A parent may hold only child stacks. A child stack folder whose name has a `.` and no `__` is read as a file, so it is not a stack and shows in the `Ignored` section of `guideline list` (top-level stacks such as `rules/next.js` are not affected).
- **`when` for stacks:** a stack's `README.md` frontmatter takes a one-line `when`, the work that needs the stack. `guideline list` shows it after the stack name, the form and the web show it, and agents that recommend blocks read it. Block settings on the web edit it.
- **Stack-level pick form:** `guideline pick` chooses whole stacks, shown as a tree. Checking a child stack checks its ancestors (marked "Ancestor"), checking a parent does not check its children, unchecking an ancestor unchecks its descendants, and unchecking a child unchecks the ancestors that were checked only because of it (unless you checked them, another chosen child is under them, or another chosen block `requires` them).
- **Admin web:** a stack page lists its child stacks and has **+ Add child stack**; child stacks have their own pages (`/s/<parent>/<child>`) and settings. The home cards show top-level stacks. Renaming a stack changes only its last name part, and its child stacks and the `requires` keys into it change with it. Moving a stack under another parent is not done on the web; use `guideline source` and `propose --from`.
- **Override tables:** a cell's overridden side is `<stack path>/<file>`. A row that points at a descendant of the overriding stack gets a warning in `guideline list`.
- `/llms.txt`, the authoring rules and the `guideline-sync` skill describe child stacks; the sync skill reads each child stack's `when` when it recommends blocks.
- **⚠️ Servers already running**: the authoring rules and the `guideline-sync` and `guideline-export` skills are seeds written only when a server first starts. On an existing server, add the "Child stacks" section and the new places of received copies to the authoring rules, and update the `guideline-sync` and `guideline-export` skills on the web, including the personal scope rows of `guideline-sync` (above all `setup-personal`, so agents do not change committed files for a personal stack) (see [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#update-the-seed-on-a-running-server)). `llms.txt` is rebuilt per request and changes right away. Redeploy the server together with the CLI: the pick form's `/static/selection.js` changed. Also fix the `ruler` stack of your source, which still describes `.ruler/` as the source and `prepare` as `ruler apply` (see [Move projects to the `.guideline/` layout](docs/manual/en/how-to/upgrade.md#move-projects-to-the-guideline-layout)).

### Changed

- **Breaking: the project layout.** Received guidelines are copies in `.guideline/`, exactly as in the source (`.guideline/rules/<stack>/`, `skills/`, `agents/`, `mcp/`), instead of in `.ruler/<stack>/` and `docs/guideline/`. Overrides move to `.guideline/overrides/<stack path>/` (`override.md`, `override.d/*.md`). Commit `.guideline/`, `guideline.json`, `guideline-lock.json`, `.ruler/ruler.project.toml` and `.gitignore`.
- **Breaking: generated files are git-ignored.** `.ruler/<stack>/`, `.ruler/guideline.md`, `.ruler/skills/`, `.ruler/agents/`, `.ruler/ruler.toml` and `docs/guideline/` are generated by `guideline apply` and listed in a block of `.gitignore`. Edits there are overwritten. A fresh clone or a new worktree has none of them, so run `guideline apply` (or let `prepare` do it).
- **Breaking: `.ruler/ruler.project.toml`.** The ruler settings of the project (agents, `nested`, `output_path`, MCP servers you wrote yourself) move there; the committed `.ruler/ruler.toml` becomes generated from it plus the received MCP servers. `nested = true` for a monorepo goes in the git root's `ruler.project.toml`. A received MCP table you changed stays in `ruler.project.toml`; `status` shows the MCP as current and reports the `mcp-conflict` to-do.
- **Breaking: the lock is version 3.** An older CLI cannot read it ("version is not 1 or 2"), so upgrade the CLI of everyone who shares the project. A lock version this CLI does not know now says to update the CLI.
- **Moving existing projects.** `pick` and `update` move a project of the old layout: copies to `.guideline/` with the project's edits kept, overrides to `.guideline/overrides/`, `ruler.toml` to `ruler.project.toml`, old copies out of the git index (`git rm --cached`), and `prepare` from `ruler apply` to `guideline apply` when `guideline-manage` is a dependency and `ruler apply` has no arguments (otherwise a `dev-dependency` or `prepare-manual` to-do, repeated by `status` and `update` until it is fixed: until then `prepare` in a clone runs only ruler and writes an `AGENTS.md` without the guidelines; without a `package.json`, an `apply-hook` to-do). The move lists the files it wrote and runs ruler, also when nothing else is received or the pick form is cancelled. Pulling the move commit deletes the old generated files from a teammate's working tree: run `guideline apply` right away, not `ruler apply` alone. Until the move, `status`, `propose` and `apply` stop with exit code 2 ("This project still uses the old layout"). See [Upgrade the server and the CLI](docs/manual/en/how-to/upgrade.md#move-projects-to-the-guideline-layout).
- **To-dos that went away:** `mcp-local` (an MCP copy is proposed like any other copy from `.guideline/mcp/<name>/server.json`) and `moved` (a copy has one place).
- A broken file in `.guideline/` that cannot be composed is reported as a `blocked` to-do that names its path in `.guideline/`. The `mcp-conflict` to-do says how to send a changed received MCP table upstream.
- The pick form compares only the copies in `.guideline/`. A hand-made `.claude/skills/<name>` or `.mcp.json` entry with the name of a received skill or MCP server is no longer shown as different and is overwritten by ruler.
- **Breaking: `guideline.json` version 3.** `items` are block keys (`rules/<stack path>`, `skills/<name>`, `agents/<name>.md`, `mcp/<name>`), not file paths, and a child stack is listed with its ancestors. Versions 1 and 2 are still read and are rewritten as version 3 when `pick` or `update` writes them. An older CLI cannot read version 3 ("version is not 1 or 2"), so upgrade the CLI of everyone who shares the project.
- **Breaking: the pick form needs CLI and server 0.24 or later.** The form API refuses a request without `formVersion: 2` with 426 "update the guideline CLI to 0.24.0 or newer". A 0.24 CLI that meets an older server cancels that source's form ("This server is older than the CLI"), leaves the source as it was, and exits with 1 when no source was picked. `update`, `status` and `propose` need no server upgrade.
- **Breaking: no `new-file` to-do.** Picking stacks takes every file of a stack, so `guideline update` and `guideline status` no longer report new files in a chosen stack, and `status` no longer prints "New files in chosen stacks". A file the source removes from a chosen stack shows as `upstream` in `status` (`both` when the project also edited it) and `update` deletes it; an edited copy is kept with a `leftover` to-do.
- In the pick form, a guideline file (`NN-*.md`) in a sub-folder of `.ruler/<stack>/` that is not in the source now shows as removed from source. Keep project-only rules in `override.md` or `override.d/`, not inside a stack folder.
- **Admin web on a phone:** on a block page the file list comes first, above the document, as one row you swipe sideways that starts at the file you are viewing (a block with folders, such as a skill, keeps its folder tree in a short scrolling box), and the block list moves to the bottom. The page action buttons share the width.
- **Admin web:** grey helper text has more contrast, 4.5:1 or more on the page and sidebar backgrounds in light and dark mode; on a selected item in the block list and on the selected step of the pick form it takes the item's own colour. Links, buttons and folder toggles show one green focus ring when you move with the keyboard. Numbers in tables, counts and the version line up. Cards lift a little on hover (not with reduced motion). The login, CLI sign-in and error screens are a framed panel.

### Fixed

- **`--json` output is valid JSON again when ruler runs.** ruler's own output now goes to stderr, so `pick`, `update` and `apply` with `--json` print only the JSON result on stdout.
- **Admin web: warning badges keep their size.** The warning count on home cards and the warning chip in the file view no longer take the padding and margin of the page warning box, so a card's badges stay one line high. The same fix changes the warning lines of the pick form (a block that needs a block you did not choose): they lose the yellow box (background, padding, rounded corners and the space below) and are one line of yellow text under the row.

## 0.23.0

- **Proposal contents in the API:** `GET /api/v1/proposals/<number>?diff=1` adds `diff` to each change, a unified diff from the base content to the proposed content (labels `base` and `proposal`; `null` when either side is not text), the same diff the web proposal page shows. `?content=1` adds the content in the upload format (`text`, `base64` or `delete: true`). Both can be combined; without them the response is unchanged. Who can see a proposal is unchanged: issued tokens see their own, the admin token and `admin` scope tokens see all.
- **`guideline proposals [number]`:** lists the server's proposals (`--status pending|accepted|rejected`), or shows one with whether it is Outdated, its conflicting paths and each file's diff. `--json` prints the server's response. Accept and reject stay on the web and the API.
- **Mixed versions**: on an older server, `guideline proposals <number>` says the server cannot send diffs and shows only the file list.
- `/llms.txt` documents the proposal detail API and `guideline proposals`.

## 0.22.0

- **opencode is a default agent:** the `guideline pick --new` form offers opencode next to claude and codex, checked by default, and `agents` in `guideline.json` accepts `opencode`.
- **Admin web:** on a block page, the file tree moved from the right side to beside the block list (block list · file tree · document).

## 0.21.0

- **`missing-requires` to-do:** `guideline update` and `guideline status` report a to-do for each received block that needs (`requires`) blocks the project has not received. `data.missing` lists the missing block keys. With several sources, each source is judged by its own `requires` and its own blocks, before aliases.
- `/llms.txt` documents `--source`.
- **⚠️ Servers already running**: the `guideline-sync` skill is a seed written only when a server first starts. On an existing server, add `status` to the first line of its "Handling to-dos" section and add the `missing-requires` row on the web (see the language pack's `templates/skills/guideline-sync/SKILL.md`). `llms.txt` is rebuilt per request and changes right away.

## 0.20.0 — Admin tokens apply directly

- **`GET /api/v1/whoami`**: returns the sent token as `{ kind, name, scope }` — the admin token is `{ kind: "admin", name: null, scope: "admin" }`, an issued token is `{ kind: "token", name, scope }`. No token, or a wrong or revoked one, gets 401 even with `PUBLIC_READ=1`.
- **`guideline propose` applies directly with an `admin` scope token.** It asks `whoami` first; with the `admin` scope it sends `apply: true`, otherwise a proposal as before. `--review` always sends a proposal, `--apply` still applies explicitly, and both together are a usage error (exit code 2). The result says it was applied directly because of the admin token, `--dry-run` says which of the two sending would do, and `--json` adds `mode` (`apply` or `proposal`).
- **`guideline status` and `guideline login` show the token's scope** (`token` in `status --json`).
- **Mixed versions**: a 0.20 CLI on an older server gets 404 from `whoami` and sends proposals as before; status and login show no scope. An older CLI on a 0.20 server behaves as before.
- **⚠️ Servers already running**: the `guideline-export` skill is a seed written only when a server first starts. Its step 2 used to say `--apply` only when the user asked to skip review. On an existing server, rewrite that step on the web to say that with an `admin` token `guideline propose` applies directly and `--review` asks for a review (see the language pack's `templates/skills/guideline-export/SKILL.md`). The same goes for the "send an edited copy upstream" row of `guideline-sync`. `llms.txt` is rebuilt per request and changes right away.
- The schema is unchanged.

## 0.19.0 — Pick flow

- **Required blocks**: `requires: [rules/x]` in a block's frontmatter. The export form checks them too, and `/api/v1/catalog` adds a `requires` map. Edit them under "Required blocks" in the web block settings; renaming a block also fixes other blocks' `requires`.
- **Agent recommendations**: a form opened with `guideline pick --recommend <file>` has the recommended blocks checked, with reasons. The form goes in steps (guidelines → MCP → subagents → skills → review), and category buttons only filter.
- **⚠️ Servers already running**: the `guideline-sync` skill and the authoring rules (`docs/authoring.md`) are seeds written only when a server first starts. On an existing server, add the "Recommend and receive" section to that skill and the "Required blocks" section to the authoring rules on the web (see the same files under the language pack's `templates/`). `llms.txt` is rebuilt per request and changes right away.
- The schema is unchanged.

## 0.18.0 — Web cleanup

- **Docs** (`/docs`) replaces 0.17's Settings (`/settings`). It is the first kind tab and shows and creates `docs/<name>.md` documents. The authoring rules (`authoring.md`) and the management additions (`management.md`) are grouped as "Also read by agents" and cannot be renamed or deleted on the web. New documents are not sent to projects.
- The pages for files outside blocks, ignored items and warnings are gone. The web handles only blocks and documents made through this service.
- **Block settings** (`/settings/<kind>/<name>`, admin): save the display name and categories, add or upload files, rename the block (also fixing the `name:` line of subagents and skills) or delete it. The block page's right side keeps only the file tree (always ● · reference ○) and a button to this page; "Download block" moved to the top button row.
- **Display name**: `label` in a block's frontmatter. Shown on the web, in the export form and in `guideline list`, and added to `/api/v1/catalog` as a `labels` map.
- **History and proposals**: lists show 30 per page (`?page=`; the old `?before=` is ignored), and revision and proposal pages show the changed files as a tree (kind → block → file) on the left and one chosen file (`?file=`) in the middle. Diffs longer than 80 lines fold.
- The schema is unchanged.

## 0.17.0 — Blocks and admin tokens

- **The web is organized by blocks.** Lists show stacks, skills, subagents and MCP servers; a block page shows the block list on the left, the chosen document in the middle and the block's files on the right. New file, upload, rename, delete and download live on the block page; lists only add blocks. The old file browser (`/f/…`, `/d/…`) and the whole-source export (`/export.tar.gz`) are gone.
- **Settings** holds what belongs to no block: the authoring rules, skeleton stacks, items the lists ignore, and warnings. **Usage** renders llms.txt with a "Copy link" button; it is open even with `PUBLIC_READ=0`.
- **Domain stacks**: a stack named `<tool>__<domain>` shows the tool name with a domain tag. Paths and API names are unchanged.
- **Token scope `admin`**: applies directly (`apply: true`, `guideline propose --apply`; from 0.20 `guideline propose` does it by default), sees every proposal, and accepts or rejects through the API. It cannot log in to the web or manage tokens.
- **Deleting tokens**: a revoked token can be deleted from the list. The row stays hidden in the DB because revisions point to it; its name can be reused.
- **Schema 5**: tokens get the `admin` scope and a deleted flag. A 0.16 server's DB is backed up and upgraded at start.

## 0.16.0 — Public read

- **`PUBLIC_READ`** (default 1): viewing guidelines (web pages, read API, CLI pick/update/list) needs no login or token. With 0, the web needs an admin login and the API and CLI need a read token, as in 0.15.
- Changing guidelines (edit, revert, upload), the proposal pages and API, token management and CLI login approval stay admin-only (tokens for the proposal API) regardless of the setting. Visitors don't see those buttons and get "Log in" at the top.
- Even on a public server, a wrong or revoked token gets 401.
- A public server lets anyone create a form (`POST /api/v1/forms`) without a token. Its result needs the form URL's link token in the `X-Form-Link` header.
- `/api/v1/health` reports `publicRead`. Fetching without a token needs CLI 0.16 or later (the 0.15 CLI stops before asking the server when it has no token).

## 0.15.0 — Language and seed

- **The default language is now English.** To keep Korean, set `GUIDELINE_LANG=ko` in your shell and in the server environment. Otherwise the next `update` rewrites the management guideline (`.ruler/guideline.md`) and the index (`99-reference.md`) in English.
- **Language**: one language per server process (`GUIDELINE_LANG`). There is no in-page language switch. Put user language packs in `GUIDELINE_LOCALES_DIR` or `locales/<code>/` in the data folder and restart the server.
- **Seed**: when a server with no revisions starts, it adds `docs/authoring.md`, `skills/guideline-sync/SKILL.md` and `skills/guideline-export/SKILL.md` in the server language as revision 1 (author `system`, source `seed`).
- **The 0.10 commands for a guideline repository are gone.** `init`, `pick`/`update` inside a guideline repository and that repository's management skills were removed; the source lives only on the guideline server.
- **Checking a source folder** is `guideline list <folder>` (the current folder is no longer treated as a source automatically).
- Markers in human-written guidelines are read in English (`## Overrides of other stacks`, ``Overrides: `<stack>/<file>` "<section title>"``, `## Build on apply`) and in their earlier Korean forms alike, so existing guidelines need no edits.
- **Schema 4**: `seed` is added to the revision sources. A 0.14 server's DB is backed up and upgraded at startup.

## 0.13 — Proposals

- Each proposal holds, per file, the new content (or deletion) and the source hash the proposer saw (base). On accept, if the source is unchanged it is taken as is; if it changed, a line-based 3-way merge combines them. If any file overlaps, it cannot be accepted (Outdated).
- Accepting is one revision (source `proposal`, author = token name, message "proposal #<number>: <title>").
- Issued tokens see only their own proposals. Only admin tokens can use `apply: true`.
- **Schema 3**: `proposals` and `proposal_changes`. A 0.12 server's DB is backed up and upgraded at startup.

## 0.12 — Applying to projects

- **CLI login**: `guideline login` opens `/cli/login`. Clicking "Issue" in an admin session sends a single-use, two-minute code to the CLI's `127.0.0.1` callback, and the CLI exchanges it at `POST /api/v1/cli/token` for a read token (named `cli-<host>-<6 chars>`). Revoke issued tokens on the "Tokens" page.
- **Forms**: `POST /api/v1/forms` (read token, 2 MB body) creates a form and returns `/forms/<id>?k=<link token>`. The link covers only that form and turns into a cookie (and leaves the address) when first opened. A form expires if not opened within 10 minutes, or after 90 seconds without page signals once opened. Forms finished more than a day ago are deleted when a new form is created.
- **New API**: `GET /api/v1/archive?rev=` (tar.gz), `GET /api/v1/forms/<id>/result?wait=`, `POST /api/v1/cli/token`, `DELETE /api/v1/tokens/self`. `/api/v1/health` reports `api: 2`.
- **`/llms.txt`**: usage and setup guide that opens without login (the language pack's `templates/llms.txt`, with `{{SERVER}}` filled from `PUBLIC_URL`). Linked from "Usage" at the top of the admin web and from the login page.
- **Schema 2**: the `forms` table is added. A 0.11 server's DB is backed up and upgraded at startup.
