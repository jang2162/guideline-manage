**English** | [한국어](../../ko/how-to/back-up-and-restore.md)

# Back up and restore the server

This guide explains the server's automatic backups and how to restore one.
It is for the person who runs the guideline server.

## Automatic backups

- At startup and every 24 hours after, the server writes `backups/guideline-<YYYYMMDD-HHmmss>.db` (UTC) in the data folder. An empty server is not backed up.
- It deletes automatic backups beyond `GUIDELINE_BACKUP_KEEP` (default 14).
- Two backups are never deleted automatically: `guideline-before-postgres-….db`, written before the data of 0.34 or older moves to PostgreSQL, and `guideline-before-restore-<time>.db`, written before a restore.
- One file holds all guidelines with their history, the proposals and the issued tokens (as hashes). It does not hold accounts, web logins or `.env`.
- Backups leave out pick forms. They live for a day at most.

## Backup before an upgrade

The first start of 0.36 changes the database. Before that, the service `backup` saves the whole database to `/backups/before-0.36.0.dump` in the Docker volume `backups`. It runs once per such release. An empty server has nothing to back up.

- If it fails, `migrate` does not start and the database stays as it is. `docker compose logs backup` has the reason, for example a full disk.
- The file is readable by root only and is never deleted automatically. To keep it elsewhere, copy it out:

  ```bash
  docker compose run --rm --no-deps -T --entrypoint cat backup /backups/before-0.36.0.dump > before-0.36.0.dump
  ```

Going back to 0.35 does not need it: see [Go back to 0.35](upgrade.md#go-back-to-035). Restore it only if the upgrade damaged the data. **Everything saved after the upgrade is lost, including tokens and accounts.**

```bash
docker compose stop server
docker compose run --rm --no-deps -T --entrypoint sh backup -c 'dropdb --force guideline && createdb guideline && pg_restore --exit-on-error -d guideline /backups/before-0.36.0.dump'
git checkout v0.35.0
docker compose up -d --build
```

## Download guidelines

- **Download block (.tar.gz)** on a block page gives that block in the source layout.
- `GET /api/v1/orgs/default/archive` gives the whole source. The CLI uses this.

## Back up now

```bash
docker compose exec server guideline-server backup --out /data/backups/<name>.db
```

To back up the whole database with PostgreSQL's own tool, run `docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U postgres -Fc guideline' > guideline.dump`.

## Restore a backup

1. Stop the server. PostgreSQL keeps running.

   ```bash
   docker compose stop server
   ```

2. Restore the file. The current data is backed up first, and it stays as it is if the restore fails.

   ```bash
   docker compose run --rm migrate restore /data/backups/<backup>.db
   ```

3. Start the server.

   ```bash
   docker compose start server
   ```

If you restore into an empty database, for example on a new machine, the backup brings no accounts. Start the server with `docker compose up -d` and create an account with the link in its log. Reading without a login is off then. To open it, set `GUIDELINE_PUBLIC_READ=1`.

## Next

- [Upgrade the server and the CLI](upgrade.md)
- [Server environment variables](../configuration.md#server-environment-variables)
