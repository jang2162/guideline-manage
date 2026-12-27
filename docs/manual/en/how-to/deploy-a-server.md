**English** | [한국어](../../ko/how-to/deploy-a-server.md)

# Deploy a guideline server

This guide deploys the guideline server (`guideline-server`) with Docker Compose and fills it with guidelines.
It is for the person who runs the server for a team.

## Deploy with Docker Compose

`compose.yaml` at the repository root builds the server image from `server/Dockerfile`.
The build downloads packages from npm, so the machine that builds the image needs access to `registry.npmjs.org`. The running server does not.
It also starts PostgreSQL, which keeps the data in the Docker volume `pgdata`. Backups go to `DATA_HOST_DIR`.

```bash
git clone https://github.com/jang2162/guideline-manage.git
cd guideline-manage
cp .env.example .env
```

Fill in `.env` as described in [Server environment variables](../configuration.md#server-environment-variables).

1. Create `DATA_HOST_DIR` on the server and give it to uid 1000.

   ```bash
   sudo chown 1000:1000 <DATA_HOST_DIR>
   ```

2. Create an admin token and put it in `.env` as `GUIDELINE_ADMIN_TOKEN`.

   ```bash
   openssl rand -base64 48
   ```

3. Create a database password and put it in `.env` as `POSTGRES_PASSWORD`.

   ```bash
   openssl rand -hex 24
   ```

4. Build and start the server.

   ```bash
   docker compose up -d --build
   ```

   The log (`docker compose logs`) shows `guideline-server listening on port 3000`. On an empty DB it also shows `seeded the empty server with <language> guidelines (r1)`.
5. Open `PUBLIC_URL`. Anyone can browse guidelines and history and download them without logging in (with `GUIDELINE_PUBLIC_READ=0`, a login is required). To edit, revert, review proposals or manage tokens, select **Log in** at the top (`/login`) and enter the admin token.

Leave TLS and the reverse proxy to the server's existing setup.
Behind a single reverse proxy, set `GUIDELINE_TRUST_PROXY=1`. If the proxy runs in Docker on the same host, see [Run behind a reverse proxy in Docker](#run-behind-a-reverse-proxy-in-docker).

`migrate` and `grant` prepare the database and exit with code 0. That is normal.
To change the server later, see [Upgrade the server and the CLI](upgrade.md): it checks the new version while the old one is running.

If the server does not start, the first log line is the reason. See [Troubleshooting](../troubleshooting.md#the-server-does-not-start).

### Run behind a reverse proxy in Docker

`compose.yaml` opens a port on the host. When the proxy is a container on the same host, put both on one Docker network and close that port.
Write the difference in `compose.override.yaml` next to `compose.yaml`. Git ignores this file, so it stays on the server.

```yaml
# compose.override.yaml
services:
  server:
    ports: !reset []      # close the host port; only the proxy reaches the server
    networks: !override
      - proxy

networks:
  proxy:
    external: true
    name: ${PROXY_NETWORK:?PROXY_NETWORK is required}
```

1. Find the name of the proxy's network with `docker network ls`, and add it to `.env` as `PROXY_NETWORK`. The network must exist before you start the server.
2. Set `GUIDELINE_TRUST_PROXY=1` in `.env`.
3. Check the two files together. No output means they are valid.

   ```bash
   docker compose -f compose.yaml -f compose.override.yaml config --quiet
   ```

4. Start the server with both files, in this order.

   ```bash
   docker compose -f compose.yaml -f compose.override.yaml up -d --build
   ```

5. Point the proxy at port 3000 of the `server` container.

> [!WARNING]
> Once you pass `-f`, Compose reads only the files you name. Without the second `-f` the server starts with the host port open and outside the proxy's network.

### Deploy from a Git repository

Tools that deploy a Compose file straight from a Git repository work the same way.
For example, set up a Komodo Git Repo Stack like this:

| Setting | Value |
| --- | --- |
| Source | Repo `jang2162/guideline-manage` on `github.com`, branch `main` |
| File Paths | `compose.yaml`, then `compose.override.yaml` if you use one. Komodo reads only the files listed here, in this order |
| Environment | The variables in `.env.example`, and `PROXY_NETWORK` if you use the override file. Keep `GUIDELINE_ADMIN_TOKEN` and `POSTGRES_PASSWORD` in secret variables |
| Pre Deploy | `sh scripts/preflight.sh -p <stack name>`, with the same `-f` options as File Paths if you use an override file. `docker compose up` stops the old server before it starts the new one, so only a check that runs first can find a mistake while the old server is still up. If the check fails, the deploy stops there |
| Ignore Services | `migrate`, `grant`. They exit when they are done |
| Webhook | Off. Commits that only change the CLI would rebuild the server too |

Komodo does not create the override file: write it yourself in the directory where Komodo cloned the repository.
Do not rename the Stack: its name is part of the name of the database volume.
Cloning again deletes that directory. After you recreate the Stack or change its repository, put the file back before you deploy.

## Fill in guidelines

A new server holds only the seed: the authoring rules `docs/authoring.md` and the seed skills `guideline-sync` and `guideline-export`.
Add guidelines in one of these ways.

- **On the web:** add a block from a list (**Add** and so on), then use **New file** on the block page.
- **Through the API:** upload many files at once to the proposals API with the admin token and `apply: true`. One request takes up to 500 changes and 20 MB.

  ```bash
  curl -s -X POST http://localhost:3000/api/v1/orgs/default/proposals \
    -H "Authorization: Bearer $GUIDELINE_ADMIN_TOKEN" -H 'Content-Type: application/json' \
    -d '{"title":"first fill","apply":true,"changes":[{"path":"rules/base/00-agent.md","text":"---\nload: always\n---\n\n# Agent\n","base":null}]}'
  ```

- **From an old guideline repository clone:** start an empty server with `GUIDELINE_SEED=off` first, so its files do not clash with the seed. Then upload the clone's `rules/`, `skills/`, `agents/`, `mcp/` and `docs/authoring.md` through the API as above.

The authoring rules that the source must follow are in the server's `docs/authoring.md`.

## Run the server locally with Docker

```bash
cp .env.example .env    # fill in GUIDELINE_ADMIN_TOKEN, PUBLIC_URL=http://localhost:3000, DATA_HOST_DIR, POSTGRES_PASSWORD
docker compose up --build
```

To run without Docker, see [Getting started](../getting-started.md#2-start-a-guideline-server).

## Next

- [Upgrade the server and the CLI](upgrade.md)
- [Back up and restore the server](back-up-and-restore.md)
- [Server environment variables](../configuration.md#server-environment-variables)
