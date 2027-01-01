**English** | [한국어](../ko/troubleshooting.md)

# Troubleshooting

This page lists error messages and symptoms with their causes and fixes.
It is for CLI users and server operators who are stuck.

## CLI

| Symptom | Cause | Fix |
| --- | --- | --- |
| `No server address` | The CLI does not know which server to use | Pass `--server <URL>` or set `GUIDELINE_SERVER` |
| `Login required: guideline login --server …` | There is no token, or it was revoked | Run the command shown |
| Messages are in the wrong language | `GUIDELINE_LANG` is not set as you want. The server uses its own environment | Set `GUIDELINE_LANG` (`en`, `ko` …) in the shell, and in the server environment for server messages |
| `The CLI is too old — upgrade guideline-manage` | The server rejected a CLI older than 0.12.0 | Run `npm install -g guideline-manage` |
| `not submitted: expired` (exit code 3) | The form was not opened within 10 minutes, or the tab was closed for 90 seconds. Nothing was written | Run `pick` again |
| The form says "This form is closed." | It was submitted, cancelled or expired | Run `pick` again in the terminal |
| `The form is gone from the server` | The server data changed while the CLI was waiting | Run `pick` again |
| `conflict` to-do | The same name exists and differs from the source | Check **show changes** in `pick`, then turn on **update** or leave it |
| `Not a ruler project` | The directory has no `.ruler/` | Move existing guidelines into `.ruler/` and try again |
| `This project still uses the old layout — run guideline update once …` (exit code 2) | `status`, `propose` or `apply` ran in a project received before 0.24 (copies in `.ruler/<stack>/`) | Run `guideline update` once; it needs the server. See [Upgrade the server and the CLI](how-to/upgrade.md#move-projects-to-the-guideline-layout) |
| `Commit or stash your changes first` | The move to the `.guideline/` layout rewrites tracked files, and tracked files in the directory have uncommitted changes | Commit or stash them and run `update` again |
| A `CLAUDE.md` appeared, or Claude Code ignores `AGENTS.md` (`stray-ruler-output` to-do) | `ruler apply` ran without `.ruler/ruler.toml`, usually right after a clone, so ruler wrote files for every agent | Run `guideline apply`. It deletes a `CLAUDE.md` that has ruler's marker and says so; one without the marker is kept, so check it and delete it yourself. Only `CLAUDE.md` is checked, so look at `git status` for other agents' files ruler wrote and delete what you do not use |
| No guidelines after a clone or in a new worktree: `.ruler/<stack>/` is missing | The generated files are not in git | Run `guideline apply` (no server needed). To do it on install, see [Set up a fresh clone](getting-started.md#6-set-up-a-fresh-clone-or-a-new-worktree) |
| The guidelines are stale after I ran only `ruler apply` | ruler reads the generated files, not `.guideline/`. After you change `.guideline/` or `ruler.project.toml`, the generated files stay old until `guideline apply` | Run `guideline apply`, which also runs ruler. `status` shows an `apply` to-do when the generated files are out of date |
| I edited `.ruler/<stack>/01-git.md` (or `docs/guideline/…`) and the edit was lost | These are generated files; every `guideline apply` rewrites them | Edit the copy in `.guideline/` and send it upstream with `guideline propose`, or write an [override](how-to/override-guidelines.md) |
| `ruler was not run: the git root … has no .ruler/ruler.toml yet` (`root-apply` to-do) | In a monorepo, a unit's `apply` stops before ruler while the git root has no `.ruler/ruler.toml` | Run `guideline apply` at the git root first, or put `.ruler/ruler.toml` with `nested = true` there yourself, then run it in the unit again |
| `git status` shows old copies as deleted, or an `untracked` to-do gives a `git rm --cached` command | The CLI took files that are now generated out of the git index (`git rm --cached`; the files stay on disk). When it could not, it gives the command | Run the command if shown, check `git status` and commit. Run `guideline apply` before `git add -A`, or the old copies come back |
| `[<table>] not added to .ruler/ruler.toml` (`mcp-conflict` to-do) | `ruler.project.toml` already has a table with that name, or the TOML shapes clash. The project's own table is kept | Check the table. If you changed a received MCP table in this project, edit `.guideline/mcp/<name>/server.json` and send it with `guideline propose`. The changed table stays in `ruler.project.toml` and `status` shows the MCP as current |
| A `.claude/skills/<name>` or an `.mcp.json` entry I made by hand disappeared after the first `pick` | A received skill or MCP server with the same name is built into `.ruler/` and ruler writes it over yours. The form no longer compares `.claude/skills` or `.mcp.json`, so it does not warn | Rename yours before you pick, or send it upstream with the `guideline-export` skill |
| `The CLAUDE.md form is no longer supported` | The project was received in the 0.12 CLAUDE.md form | Move it to ruler and run `guideline pick` again |
| `This token cannot propose` | It is a read token | Get a `propose` scope token from an admin and store it with `--token-stdin` |
| `The personal scope needs this folder to be in a git repository, and git 2.31 or newer` (exit code 2) | `pick --local` ran outside a git repository, or git is older than 2.31 | Run it in a git repository, or upgrade git. A folder outside git has no personal scope |
| `This server does not know the personal form` | The server is older than the CLI's personal form | Ask the server operator to upgrade the server ([Upgrade the server and the CLI](how-to/upgrade.md)) |
| `Cannot read …/local.json — it is not a valid personal selection` (`local-bad` to-do) | Your personal selection in git's common directory is broken. Until it is fixed, `apply` composes from the project's choice only, and `pick --local` stops without overwriting it | Fix the file, or delete it to drop your personal selection, then run `guideline apply` |
| `Cannot read …/defaults.json — it is not a valid machine defaults file` | Your machine defaults are broken, so `pick --local` stops without overwriting them | Fix or delete the file |
| `Could not write the personal generated files to git's info/exclude` | The CLI could not write `<git common dir>/info/exclude`. It writes that block before the generated files, so it stopped without writing them (exit code 1) and they are not shown as untracked | Check the file's permissions, then run `guideline apply` |
| `role-missing` to-do: "This worktree's role … is not defined in any unit" | The role file names a role that no unit's `local.json` defines, for example after `guideline role remove` or in a new clone. Only the common personal selection is used | Define the role with `guideline pick --local --role <name>`, or clear it with `guideline role use --none` |
| `role-bad` to-do: "…/guideline/role: not a valid role name" | The worktree's role file was edited by hand or is not a file. The worktree is composed without a role | Run `guideline role use <name>` or `guideline role use --none` |
| `The role is now …, but part of applying failed` | `guideline role use` wrote some generated files, then failed (for example in a unit below the git root). The new role stays | Fix the cause in the message above it, then run `guideline apply` at the git root |
| A 0.24.0 CLI reports `local-bad`, or its `pick --local` stops with exit code 1 | A newer CLI wrote `local.json` or `defaults.json` as version 2, which 0.24.0 cannot read | Upgrade the CLI ([Upgrade the server and the CLI](how-to/upgrade.md)) |
| Your personal additions are missing in another clone | The personal selection lives in that clone's git common directory. Worktrees of one clone share it; other clones do not | Run `guideline pick --local` in that clone. With [machine defaults](how-to/use-guidelines-only-on-your-machine.md#machine-defaults) the form starts pre-checked |

## Admin web

| Symptom | Cause | Fix |
| --- | --- | --- |
| Login or saving gives 403 | You opened an address other than `PUBLIC_URL` | Open the `PUBLIC_URL` address |
| Every page leads to **First setup** | The server is new and has no account | Open the link in the log. See [Finish the first setup](how-to/deploy-a-server.md#finish-the-first-setup) |
| "The setup key has expired" | The link is older than 24 hours, was used, or a newer key exists | Create a new one: `docker compose exec server guideline-server setup key` |
| The right password is refused because of too many attempts | Someone failed too often from the same address. Behind a proxy without `TRUST_PROXY`, all visitors share one | Wait for the time shown, and set [`TRUST_PROXY`](how-to/deploy-a-server.md#name-the-proxy) |
| A forgotten password, or a lost authenticator app or passkey | | Create a [recovery link](how-to/deploy-a-server.md#accounts-and-lost-passwords) on the server |
| The accept button is disabled under **Proposals** | The proposal conflicts with a change to the same place in the source (Outdated) | Resolve it with **Edit**, or reject it |

## The server does not start

The first log line is the reason.
Operating logs and configuration errors are in English whatever the language setting.

| Log | Cause | Fix |
| --- | --- | --- |
| `… was renamed to …` | The setting has its name from before 0.34 | Use the new name with the same value. See [Upgrade the server and the CLI](how-to/upgrade.md#from-033-or-older-renamed-settings) |
| `… is not set`, `… must be at least 32 characters`, `… must look like …` | A required variable is missing or too short | Fix `.env` and start again |
| `the web pages (server/ui) are not built …` | The server runs without Docker and the web pages were not built | Run `pnpm install && pnpm build:ui` and start again |
| `cannot write to … (chown 1000:1000)` | The server user (uid 1000) cannot write to the data folder | Run `chown 1000:1000` on `DATA_HOST_DIR` |
| `… has not been moved to PostgreSQL yet` | The data folder has the `guideline.db` of 0.34 or older, and `migrate` did not run or failed | Look at `docker compose logs migrate`, then deploy again. See [Upgrade the server and the CLI](how-to/upgrade.md#from-034-or-older-the-data-moves-to-postgresql) |
| `… changed after it was moved to PostgreSQL` | An older server ran on the data folder after the upgrade and saved to `guideline.db` | Choose which data to keep: the message has the command for each. See [going up again](how-to/upgrade.md#go-back-to-034) |
| `… this database is empty` | The data folder belongs to a server that had data, but the database has none. The volume was lost, or the Compose project or Stack was renamed | Bring back the old name or volume. If the data is really lost, [restore a backup](how-to/back-up-and-restore.md#restore-a-backup) |
| `service "backup" didn't complete successfully` | The [backup before an upgrade](how-to/back-up-and-restore.md#backup-before-an-upgrade) failed, so the upgrade did not start and the database is unchanged | Look at `docker compose logs backup`, usually a full disk, and deploy again. Or [go back](how-to/upgrade.md#go-back-to-035) |
| `password authentication failed` | `POSTGRES_PASSWORD` is not the one the database was created with | Put the old value back |
| `could not open the DB: … migrations …` | The server is newer than its database | Run `migrate`: `docker compose up -d` does it |

## Next

- [Configuration](configuration.md)
- [Upgrade the server and the CLI](how-to/upgrade.md)
- [All documents](../README.md)
