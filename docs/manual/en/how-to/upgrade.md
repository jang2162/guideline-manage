**English** | [한국어](../../ko/how-to/upgrade.md)

# Upgrade the server and the CLI

This guide upgrades the guideline server and the `guideline` CLI and lists the manual steps some versions need.
It is for server operators and CLI users moving to a newer release. What changed in each version is in [CHANGELOG.md](../../../../CHANGELOG.md).

## Upgrade the server

1. Check out the new release.

   ```bash
   git pull                    # or: git checkout v<version>
   ```

2. Check that the new version will start. The running server is not touched. The script also builds the image, which makes step 3 shorter.

   ```bash
   sh scripts/preflight.sh
   ```

   If you name Compose files or a project, pass the same options: `sh scripts/preflight.sh -p guideline -f compose.yaml -f compose.override.yaml`.
3. When it prints `ready to deploy`, restart.

   ```bash
   docker compose up -d --build
   ```

> [!WARNING]
> Do not skip the check. `docker compose up` stops the old server before it starts the new one, so a mistake it finds then leaves you without a server.

`migrate` upgrades the database before the server starts.
If it does not start, see [Troubleshooting](../troubleshooting.md#the-server-does-not-start).

### From 0.34 or older: the data moves to PostgreSQL

The server now keeps its data in PostgreSQL, which `compose.yaml` starts. Revision numbers, files, hashes, proposals and issued tokens stay the same, so projects and the CLI need no change.

1. Create a password with `openssl rand -hex 24` and add it to `.env` as `POSTGRES_PASSWORD`. Without it, Compose stops before it touches the running server.
2. Check out the new release and run the check above. It reads your `guideline.db` and says whether it can be moved.
3. Copy `DATA_HOST_DIR` to another disk.
4. Restart with `docker compose up -d --build`. `migrate` writes a backup, moves the data in one step and compares every table and file with the original. If anything differs, nothing is saved and the server does not start.

   ```bash
   docker compose logs migrate      # every table says "same"
   ```

- Your `compose.override.yaml` and proxy need no change, unless the file replaces the `volumes` of `server` with `!override`. The check finds that.
- `guideline.db` stays in the data folder and is not used any more. Keep it until you are sure you will not go back.
- Do not rename the Compose project or the Stack. Its name is part of the name of the database volume.
- To move a server that runs without Docker, set `DATABASE_URL` and run `guideline-server migrate`.

#### Go back to 0.34

If nothing was saved after the upgrade, check out `v0.34.0` and run `docker compose up -d --build`. `guideline.db` is still there.

If something was saved, write it to a file that 0.34 opens. Run these before you check out the old release.

```bash
docker compose stop server
docker compose run --rm migrate backup --out /data/back-to-0.34.db
mkdir <DATA_HOST_DIR>/before-0.35
mv <DATA_HOST_DIR>/guideline.db* <DATA_HOST_DIR>/before-0.35/
mv <DATA_HOST_DIR>/back-to-0.34.db <DATA_HOST_DIR>/guideline.db
git checkout v0.34.0
docker compose up -d --build
```

Keep `POSTGRES_PASSWORD` and the volume `pgdata`.

**To go up again,** check out the new release and move what 0.34 saved. The data in PostgreSQL is backed up first.

```bash
docker compose stop server
docker compose run --rm --build migrate restore /data/guideline.db
docker compose up -d --build
```

### From 0.33 or older: renamed settings

Five settings of the server have a new name. The values are the same.

| Before 0.34 | From 0.34 |
| --- | --- |
| `ADMIN_TOKEN` | `GUIDELINE_ADMIN_TOKEN` |
| `PUBLIC_READ` | `GUIDELINE_PUBLIC_READ` |
| `TRUST_PROXY` | `GUIDELINE_TRUST_PROXY` |
| `BACKUP_KEEP` | `GUIDELINE_BACKUP_KEEP` |
| `DATA_DIR` (without Docker) | `GUIDELINE_DATA_DIR` |

1. Back up the data folder.

   ```bash
   docker compose stop
   sudo cp -a <DATA_HOST_DIR> <DATA_HOST_DIR>-before-0.34
   docker compose start
   ```

2. In `.env`, add the new name of every old name you have, with the same value. Most servers have only `ADMIN_TOKEN`. Do not make a new token.
3. Check out the new release and start it.

   ```bash
   docker compose up -d --build
   ```

   If an old name has no new one yet, Compose stops with the new name before it touches the running server. Add it and run the command again.
4. When the new version works for you, delete the old names from `.env`. Docker Compose ignores an old name in `.env` once its new name is there. Without Docker, the server starts only while both have the same value. If they differ or the new name is missing, it stops and prints the new name.

> [!WARNING]
> If your `compose.override.yaml` sets one of these names under `environment:`, rename it there too. Compose does not check this place. The server starts if the value equals the new name's value. If it differs or the new name is missing, the new server stops with the new name in its log. `scripts/preflight.sh` finds this before you deploy.

**To go back to 0.33.1,** put the old names back if you deleted them, then start the old release. The DB is the same, so you lose nothing.

```bash
git checkout v0.33.1
docker compose up -d --build
```

**Other changes in 0.34:**

- The CLI and the server can be upgraded in any order. CLI 0.24 to 0.33 work with a 0.34 server, and CLI 0.34 works with an older one.
- Scripts that call the API keep working on the old addresses until 1.0.0. The new ones are in [Server API](../reference.md#server-api).
- Server logs are JSON lines.

### From 0.32 or older: the previous web pages are gone

- **The `WEB_UI` setting is gone.** You can delete it from `.env`. If it is still there, the server logs once at startup that it is not used and starts as usual. A server that used `WEB_UI=classic` shows the new pages.
- **The Korean text of the server and the CLI changed.** Commands, options, `--json` keys and values, and exit codes are the same. If a script reads the printed text, use `--json` instead.
- **If the new pages cause trouble, go back to 0.32.1.** The DB schema is the same, so there is no data to move. `WEB_UI=classic` works again there.

  ```bash
  git checkout v0.32.1
  docker compose up -d --build
  ```

### From 0.31 or older: new web pages

- **The machine that builds the image needs access to `registry.npmjs.org`.** Without it the build fails and the old container keeps running.
- **The web pages and the pick form have a new look.** Addresses, the API and the CLI are the same. Reload a pick form that was open during the upgrade, or run `pick` again.
- **Without Docker,** run `pnpm install && pnpm build:ui` before you start the server.

## Upgrade the CLI

```bash
npm install -g guideline-manage
```

- A server rejects a CLI older than 0.12.0 with "The CLI is too old — upgrade guideline-manage".
- Fetching from a public server without a token needs CLI 0.16 or later. The 0.15 CLI stops before asking the server when it has no token.
- **Upgrade the CLI and the server together to 0.24 or later** for the pick form: it chooses whole stacks and writes `guideline.json` version 3. A 0.24 server refuses an older CLI's form ("Update the guideline CLI to 0.24.0 or newer to use this server."). A 0.24 CLI skips a source whose server is older ("This server is older than the CLI", exit code 1). Updating, status and proposals do not need the server upgrade.
- `guideline pick --local` (the personal scope) and the **Fixed** marks of the pick form (called **Required** before 0.28) need a 0.24 server too. An older server does not know the personal form: `pick --local` cancels it with "This server does not know the personal form" (exit code 1).
- Commit `guideline.json` after the first `pick` or `update` with the new CLI. It is rewritten as version 3 (block keys); an older CLI cannot read it ("version is not 1 or 2").
- **Redeploy the server together with the CLI.** The pick form's script (`/static/selection.js` up to 0.31) is served by the server. From 0.24 it files the leftover skills, subagents and MCP servers of `.guideline/` under the right step. An older server shows them under the wrong step.
- **Personal roles write version 2 files.** The first `guideline pick --local` (or `guideline role remove`) with a CLI newer than 0.24.0 writes `local.json` as version 2, and saving machine defaults writes `defaults.json` as version 2. A 0.24.0 CLI cannot read them: its `apply`, `update` and `status` compose from the project's choice only (`local-bad` to-do). Its `pick --local` stops with exit code 1. Upgrade the CLI in every worktree and on every machine that shares them. Version 1 files are still read.
- From 0.28 the pick form offers **Not used · Default · Fixed** per block and the personal form turns blocks **On** or **Off**. Only the screens changed: `guideline.json`, `local.json` and the form API are the same, so a 0.24 or later CLI and server still work together in any mix. The forms are served by the server, so redeploy it to get the new screens.
- The role form (`pick --local --role`) works with a 0.24 server, which shows it as the plain personal form. Redeploy the server for the role's subtitle and the "My common choice" mark (0.28).
- A 0.20 or later CLI works with an older server. `whoami` returns 404 there, so `guideline propose` sends proposals as before, and `status` and `login` show no token scope. An older CLI on a 0.20 server behaves as before.

## Move projects to the `.guideline/` layout

Since 0.24, received guidelines are copies in `.guideline/`, and the files ruler reads (`.ruler/<stack>/`, `.ruler/guideline.md`, `.ruler/ruler.toml`, `docs/guideline/`) are generated by `guideline apply` and git-ignored.
The first `guideline update` or `guideline pick` with a 0.24 or later CLI moves a project that was received in the old layout.
Until then `status`, `propose` and `apply` stop with "This project still uses the old layout" (exit code 2).

1. Upgrade the CLI of everyone who shares the project (`npm install -g guideline-manage`), and the server too.
2. Commit your work. The move rewrites tracked files and stops with "Commit or stash your changes first" when tracked files in the directory have uncommitted changes. Untracked files do not stop it.
3. In the project, run `guideline update` once. It needs the server. The move:
   - writes the received copies to `.guideline/` and keeps the edits the project made to them (they show as "edited in project");
   - moves overrides from `.ruler/<stack path>/` to `.guideline/overrides/<stack path>/`;
   - moves the settings of `.ruler/ruler.toml` into `.ruler/ruler.project.toml`, without the MCP tables that were received unchanged. An MCP table you changed stays and leaves an `mcp-conflict` to-do;
   - composes the generated files and writes the `.gitignore` block. It takes the old copies, their indexes, the management guideline, `docs/guideline/README.md`, `ruler.toml` and the moved overrides out of the git index with `git rm --cached`. The files stay on disk. A project file you added to a stack folder stays where it is, tracked;
   - rewrites `guideline.json` as version 3, which adds the rest of each chosen stack's files (`manifest-v3` to-do);
   - changes `prepare` in `package.json` from `ruler apply` to `guideline apply` when `guideline-manage` is a dependency and `ruler apply` has no arguments. With arguments you get a `prepare-manual` to-do and change it by hand.
4. Review `git status` and commit once: `.guideline/`, `guideline.json`, `guideline-lock.json`, `.ruler/ruler.project.toml`, `.gitignore`, `package.json` and the removed old copies.
5. Add the CLI to the project if you have a `package.json`, so that `prepare` can compose the files after a clone.

   ```bash
   pnpm add -D guideline-manage    # or: npm install -D, yarn add -D, bun add -d
   guideline apply                 # changes prepare from ruler apply to guideline apply
   ```

   Without `guideline-manage` as a dependency the CLI leaves `prepare` alone and gives a `dev-dependency` to-do with the command. `status` and `update` repeat it until you add it. Until then, `prepare` in a clone or a new worktree runs only ruler and writes an `AGENTS.md` without the guidelines. Without a `package.json` you get an `apply-hook` to-do: call `guideline apply` from your setup step (Orca: `scripts.setup` in `orca.yaml`).
6. Teammates pull, upgrade the CLI and run `guideline apply` (or `pnpm install` when `prepare` calls it). The generated files are not in git.
   - Pulling the move commit deletes the old generated files (`.ruler/<stack>/`, `.ruler/ruler.toml`, `docs/guideline/`) from their working tree, because git no longer tracks them. Run `guideline apply` right away. Do not run `ruler apply` alone before it: without `.ruler/ruler.toml` ruler writes files for every agent with nested off.
   - An unmerged branch that edited an old copy (`.ruler/<stack>/NN-*.md` or `docs/guideline/<stack>/…`) gets a modify/delete conflict when it merges the move. Put the edit in the copy at `.guideline/<id>` (for example `.guideline/rules/<stack>/NN-*.md`). The copy keeps the source's frontmatter, so edit below it. Then resolve the conflict by deleting the old path.
   - In a monorepo, `guideline apply` at the git root composes every committed unit below it too.

> [!WARNING]
> **Fix the `ruler` stack of your source.** Your guideline source may have a stack that teaches ruler (for example `ruler`). It likely says `.ruler/` is the source, `ruler.toml` holds the settings and `prepare` runs `ruler apply`. That text lives on your server, not in this repository, and it is wrong for the new layout. Say that `.guideline/` holds the received copies, and that `.ruler/<stack>/`, `.ruler/guideline.md` and `ruler.toml` are generated. Say that ruler settings go in `.ruler/ruler.project.toml`, and that `prepare` runs `guideline apply`. Edit it on the web or send it with `guideline propose`.

## Update the seed on a running server

The `guideline-sync` and `guideline-export` skills and the authoring rules (`docs/authoring.md`) are a seed.
The server writes them only when it first starts on an empty DB.
A server that was started before the versions below keeps the old text, so update it by hand on the web.
`llms.txt` is rebuilt per request and changes right away.

> [!WARNING]
> **Servers started before 0.19:** add the "Recommend and receive" section to the `guideline-sync` skill and the "Required blocks" section to the authoring rules. Copy them from the same files under the language pack's `templates/`.

> [!WARNING]
> **Servers started before 0.20:** step 2 of the `guideline-export` skill says to use `--apply` only when the user asks to skip review. Rewrite it to say that with an `admin` token `guideline propose` applies directly and `--review` asks for a review. See the language pack's `templates/skills/guideline-export/SKILL.md`. Change the "send an edited copy upstream" row of `guideline-sync` the same way.

> [!WARNING]
> **Servers started before 0.21:** the `guideline-sync` skill does not handle the `missing-requires` to-do. In its "Handling to-dos" section, add `status` to the first line and add the `missing-requires` row. Copy them from the language pack's `templates/skills/guideline-sync/SKILL.md`.

> [!WARNING]
> **Servers started before 0.24:** the authoring rules have no "Child stacks" section. The `guideline-sync` skill does not tell agents to choose child stacks by their `when`. On the web, copy these from the same files under the language pack's `templates/`.
>
> - Authoring rules: the "Child stacks" section, the child stack row in "Where things go", and the `<stack path>/<file>` cell and descendant warning in "Overriding another stack". Also the places a stack lands in a project: `.guideline/rules/<stack>/`, composed into `.ruler/<stack>/` and `docs/guideline/<stack>/`. They are in "Where things go", "Setup docs", "Display names", "Child stacks" and "Aliases".
> - `guideline-sync`: the child stack sentences in steps 1 and 2 of "Recommend and receive". In "Handling to-dos", remove `new-file` from the `new-file`, `removed-upstream` row (there is no such to-do) and extend the `leftover` row.
> - `guideline-sync` for the `.guideline/` layout: the precondition about the old layout and the `guideline apply --json` row in "What to do". In "Handling to-dos", the new kinds `apply`, `root-apply`, `unit-update`, `unit-problem`, `root-ruler-toml`, `no-copy`, `override-unchosen`, `mcp-conflict`, `untracked`, `stray-ruler-output`, `migrated`, `manifest-v3`, `prepare`, `prepare-manual`, `dev-dependency` and `apply-hook`. Remove `mcp-local`. The `mcp-build`, `subagents-off` and `nested-off` rows now name `.ruler/ruler.project.toml`. The `alias` row names `.guideline/overrides/<new name>/`. The Rules say not to edit `.guideline/` copies or the generated files.
> - `guideline-sync` for the personal scope: the precondition sentence about the personal form in monorepo subdirectories, and the two personal rows in "What to do". The "Personal scope" section: `pick --local`, recommending with `{"add": …, "remove": …}` from the worker's own tools, and Required blocks. Under "Handling to-dos", the `scope: "personal"` paragraph and the rows `setup-personal`, `personal-ignored`, `personal-shadowed`, `personal-revision`, `personal-sync`, `local-bad`, `ruler-leftover`, `override-target` and `unit-write-failed`. The `unit-update` and `unit-problem` rows now name `update`, `pick` and `pick --local` at the git root. The `removed-upstream` row has a personal sentence, and the Rules say not to edit personal copies. The `setup-personal` row matters most: without it an agent sets up a personal stack like any other and may change committed files.
> - `guideline-export`: in step 1 and the example table, the places of the received copies (`.guideline/…`) and overrides (`.guideline/overrides/<stack path>/`), and `.ruler/ruler.project.toml` as the project's MCP settings.

> [!WARNING]
> **Servers started before 0.25:** the `guideline-sync` skill does not know personal roles. On the web, copy these from the language pack's `templates/skills/guideline-sync/SKILL.md`. They are the role row in "What to do" and step 6 of "Personal scope" (`pick --local --role`, `guideline role use`). Also copy the `role-missing` and `role-bad` rows in "Handling to-dos". Without them an agent does not know how to answer `role-missing` and `role-bad`.

> [!WARNING]
> **Servers started before 0.26:** the `guideline-sync` skill does not know `pick --recommend … --yes` (applying a recommendation without the form) or recommended removals in the project form. On the web, copy these from the language pack's `templates/skills/guideline-sync/SKILL.md`. In "What to do", the "Apply the recommendation without the form" row. In "Recommend and receive", the `{"add": …, "remove": …}` sentences in steps 3 and 5. Also its step 6: `--yes` only when the user said to apply without the form. In "Personal scope", the `--yes` sentences in step 3. Without them an agent keeps opening the form, which is safe. With only part of them it may skip the form when the user did not ask for that.

> **Servers started before 0.27:** the `guideline-sync` skill does not know `guideline agents`. On the web, copy the coding-agent row in "What to do" and the `agents-mismatch` and `agents-unreadable` rows in "Handling to-dos" from the language pack's `templates/skills/guideline-sync/SKILL.md`. Without them an agent may open the form to change agents, which cannot change them.

> [!WARNING]
> **Servers started before 0.28:** the `guideline-sync` skill calls Fixed blocks "Required" and says the role form's project column reads "project + my common selection get it". On the web, copy these from the language pack's `templates/skills/guideline-sync/SKILL.md`. In "Personal scope", step 4 and the `--role` sentence of step 6. Step 5 of "Recommend and receive", and the `personal-ignored` row in "Handling to-dos". Without them an agent describes the old screen; the behavior is the same.

> [!WARNING]
> **Servers started before 0.30:** the `guideline-sync` skill does not say that a block gone from the source can be recommended for removal. On the web, copy step 5 of "Recommend and receive" and the `removed-upstream` row in "Handling to-dos" from the language pack's `templates/skills/guideline-sync/SKILL.md`. Without them an agent leaves the block for the form, which still works.

> [!WARNING]
> **Korean servers started before 0.33:** the `guideline-sync` and `guideline-export` skills quote the old Korean CLI messages, such as the ones for a missing login, a name clash and a direct apply. The [Korean page](../../ko/how-to/upgrade.md) shows them. On the web, copy the quoted messages from the same files under the language pack's `templates/skills/`. Without them an agent can still tell what is meant, but may miss a message it looks for word by word.

**Servers started on 0.35 or older:** the authoring rules name real-looking servers in the examples of `<tool>__<domain>`. The rules are the same. If you want the `example.com` addresses, copy the examples in "Display name" and "Domain stacks" from the language pack's `templates/authoring.md` on the web.

## Next

- [Back up and restore the server](back-up-and-restore.md)
- [Troubleshooting](../troubleshooting.md)
