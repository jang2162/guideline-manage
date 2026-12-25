# guideline-manage — project instructions

## What this repository is

The `guideline` CLI (npm package `guideline-manage`) and the guideline server (`server/`, Docker Compose). The server holds a team's shared coding-agent guidelines; the CLI picks them into ruler projects and proposes changes back. The source of the guidelines is on the server, not in this repository: `.guideline/` holds received copies, except `.guideline/overrides/`, which this project writes.

## Rules

- Run `pnpm test` after changing code, `locales/`, user docs, `CHANGELOG.md`, `mise.toml` or `.github/workflows/`: tests check those files too. Tests run with `GUIDELINE_LANG=ko`.
- Every user-facing string goes through `t()` with a key in `locales/en/messages.json`; add the Korean text to `locales/ko/messages.json` too.
- Use pnpm. Do not create `package-lock.json`. The CLI has no runtime dependencies; keep it that way.
- User docs are English in `docs/manual/en/` with a Korean copy in `docs/manual/ko/` (same file names and structure) and `README.ko.md`; change both. The `<!-- source: … @ v<version> -->` line of the copy is raised at release (`CONTRIBUTING.md` "Releases"). `CHANGELOG.md` and `CONTRIBUTING.md` are English only.
- Record user-visible changes under `Unreleased` in `CHANGELOG.md`.
- Server data belongs to an organization. Read and write it only through `ctx.org` (`server/src/org.ts`); a query outside it fails with a permission error. New tables with `org_id` get RLS in their migration (`server/src/pg/migrations/`), and `server/test/isolation.test.js` covers every table. Never edit a released migration: add a new file.
- Try server changes on a local server with its own database and `GUIDELINE_DATA_DIR` (`CONTRIBUTING.md` "Development"). Never send test data to the server named in `guideline.json`: it is in production use.
- To try the CLI on a real project, use a separate clone of it. Do not run `guideline pick` or `guideline update` in the project's own checkout unless the user asks for that project.
