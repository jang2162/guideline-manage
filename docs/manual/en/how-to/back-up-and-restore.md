**English** | [한국어](../../ko/how-to/back-up-and-restore.md)

# Back up and restore the server

This guide explains the server's automatic backups and how to restore one.
It is for the person who runs the guideline server.

## Automatic backups

- At startup and every 24 hours after, the server writes `backups/guideline-<YYYYMMDD-HHmmss>.db` (UTC) in the data folder. An empty server is not backed up.
- It deletes automatic backups beyond `GUIDELINE_BACKUP_KEEP` (default 14).
- Two backups are never deleted automatically: `guideline-before-postgres-….db`, written before the data of 0.34 or older moves to PostgreSQL, and `guideline-before-restore-<time>.db`, written before a restore.
- One file holds all guidelines with their history, the proposals and the issued tokens (as hashes). It does not hold web logins or `.env`.
- Backups leave out pick forms. They live for a day at most.

## Download guidelines

- **Download block (.tar.gz)** on a block page gives that block in the source layout.
- `GET /api/v1/orgs/default/archive` gives the whole source. The CLI uses this.

## Back up now

```bash
docker compose exec server node server/bin/guideline-server.js backup --out /data/backups/<name>.db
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

## Next

- [Upgrade the server and the CLI](upgrade.md)
- [Server environment variables](../configuration.md#server-environment-variables)
