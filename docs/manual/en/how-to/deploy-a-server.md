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

2. Create the two secrets of the server and add them to `.env`. Nobody logs in with them. [Keep the two secrets](#keep-the-two-secrets) says what each one is for.

   ```bash
   printf 'AUTH_SECRET=%s\n' "$(openssl rand -base64 32)"
   printf 'SECRET_ENCRYPTION_KEYS=k1:%s\n' "$(openssl rand -base64 32)"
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
5. [Finish the first setup](#finish-the-first-setup) with the link in the log.

Leave TLS and the reverse proxy to the server's existing setup.
Behind a reverse proxy, [name the proxy](#name-the-proxy) in `TRUST_PROXY`. If the proxy runs in Docker on the same host, see [Run behind a reverse proxy in Docker](#run-behind-a-reverse-proxy-in-docker).

`backup`, `migrate` and `grant` prepare the database and exit with code 0. That is normal.
To change the server later, see [Upgrade the server and the CLI](upgrade.md): it checks the new version while the old one is running.

If the server does not start, the first log line is the reason. See [Troubleshooting](../troubleshooting.md#the-server-does-not-start).

### Finish the first setup

A new server has no accounts and shows no guidelines to anyone until you finish this.

1. Find the link in the log. It works once, within 24 hours.

   ```bash
   docker compose logs server
   ```

   ```text
   guideline needs its first setup.
   Open this link within 24 hours. It works once.

     https://guideline.example.com/setup#XXXXX-XXXXX-XXXXX-XXXXX
   ```

   If it has expired, create a new one with `docker compose exec server guideline-server setup key`.
2. Open the link. Enter a name for your organization and choose what visitors without a login can do: **Block** (already selected) or **Let them read guidelines**.
3. Choose how people log in.
   - **Password**: each person can still turn on a second factor.
   - **Password and a second factor**: everyone must add an authenticator app or a passkey.
4. Create your admin account and select **Finish setup**.

Anyone who can read the log before you finish can create the first account. Finish the setup right after you start the server.

### Who can read without a login

This covers the web pages, the read API and CLI `pick`, `update` and `list`. Editing, proposals and tokens always need a login or a token.

| `GUIDELINE_PUBLIC_READ` | New server | Server upgraded from 0.35 or older |
| --- | --- | --- |
| `1` or `0` | The setting decides. The first setup shows it and does not ask | The setting decides |
| Not set | Your answer in the first setup | Stays as it was. It was open if the setting was not there |

To change it later, set `GUIDELINE_PUBLIC_READ` in `.env` and restart with `docker compose up -d`. If you remove the line again, the last state stays.

### Accounts and lost passwords

Run these on the server.

| Command | Does |
| --- | --- |
| `docker compose exec server guideline-server admin create <username>` | Creates another admin. It asks for the password |
| `docker compose exec server guideline-server admin list` | Lists the accounts |
| `docker compose exec server guideline-server admin reset-link <username>` | Prints a link that sets a new password. It works once, within 24 hours |
| `docker compose exec server guideline-server admin reset-link <username> --reset-2fa` | The same, and using the link also removes the authenticator app, recovery codes and passkeys. For someone who lost them all |
| `docker compose exec server guideline-server admin sign-in-policy password-and-second-factor` | Requires a second factor from everyone. `password` turns the requirement off. The running server follows within 10 seconds |

- After you require a second factor, people without one can only add one. Whoever knows the password can do that first, so ask them to log in right away. The command lists their names.
- People change their own password, authenticator app, passkeys and recovery codes on the page behind their name at the top of the web pages.

### Keep the two secrets

| Setting | If you change or lose it |
| --- | --- |
| `AUTH_SECRET` | Everyone is logged out. Nothing else is lost |
| `SECRET_ENCRYPTION_KEYS` | Codes from authenticator apps stop working. Passkeys and recovery codes still work, and `admin reset-link --reset-2fa` lets people start over |

Keep a copy outside the server. The automatic backups do not contain them.

To change `SECRET_ENCRYPTION_KEYS`, add the new key in front (`k2:<new key>,k1:<old key>`), restart with `docker compose up -d`, and run `docker compose exec server guideline-server secrets renew`. `docker compose restart` does not read the changed `.env`. Remove the old key after the command names the new key (`k2`) and prints `Signing in no longer needs the old keys.`

### Name the proxy

The server counts wrong passwords per visitor. Behind a proxy it sees only the proxy's address, so one person's mistakes can block others. `TRUST_PROXY` names the proxies whose `X-Forwarded-For` the server believes.

- Write addresses or ranges, separated by commas: `172.18.0.0/16`.
- For a proxy in Docker, this prints the range of its network: `docker network inspect <network> --format '{{range .IPAM.Config}}{{.Subnet}} {{end}}'`.
- `uniquelocal` stands for every private range, `loopback` for this host.

> [!WARNING]
> Name only ranges where nothing but your proxy connects to the server. Anyone else in the range can claim any address.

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
2. Set `TRUST_PROXY` in `.env` to the range of that network. See [Name the proxy](#name-the-proxy).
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
| Environment | The variables in `.env.example`, and `PROXY_NETWORK` if you use the override file. Keep `AUTH_SECRET`, `SECRET_ENCRYPTION_KEYS` and `POSTGRES_PASSWORD` in secret variables |
| Pre Deploy | `sh scripts/preflight.sh -p <stack name>`, with the same `-f` options as File Paths if you use an override file. `docker compose up` stops the old server before it starts the new one, so only a check that runs first can find a mistake while the old server is still up. If the check fails, the deploy stops there |
| Ignore Services | `backup`, `migrate`, `grant`. They exit when they are done |
| Webhook | Off. Commits that only change the CLI would rebuild the server too |

Komodo does not create the override file: write it yourself in the directory where Komodo cloned the repository.
Do not rename the Stack: its name is part of the name of the database volume.
Cloning again deletes that directory. After you recreate the Stack or change its repository, put the file back before you deploy.

## Fill in guidelines

A new server holds only the seed: the authoring rules `docs/authoring.md` and the seed skills `guideline-sync` and `guideline-export`.
Add guidelines in one of these ways.

- **On the web:** add a block from a list (**Add** and so on), then use **New file** on the block page.
- **Through the API:** upload many files at once to the proposals API with an `admin` scope token from the **Tokens** page and `apply: true`. One request takes up to 500 changes and 20 MB.

  ```bash
  curl -s -X POST http://localhost:3000/api/v1/orgs/default/proposals \
    -H "Authorization: Bearer $GUIDELINE_TOKEN" -H 'Content-Type: application/json' \
    -d '{"title":"first fill","apply":true,"changes":[{"path":"rules/base/00-agent.md","text":"---\nload: always\n---\n\n# Agent\n","base":null}]}'
  ```

- **From an old guideline repository clone:** start an empty server with `GUIDELINE_SEED=off` first, so its files do not clash with the seed. Then upload the clone's `rules/`, `skills/`, `agents/`, `mcp/` and `docs/authoring.md` through the API as above.

The authoring rules that the source must follow are in the server's `docs/authoring.md`.

## Run the server locally with Docker

```bash
cp .env.example .env    # fill in AUTH_SECRET, SECRET_ENCRYPTION_KEYS, PUBLIC_URL=http://localhost:3000, DATA_HOST_DIR, POSTGRES_PASSWORD
docker compose up --build
```

To run without Docker, see [Getting started](../getting-started.md#2-start-a-guideline-server).

## Next

- [Upgrade the server and the CLI](upgrade.md)
- [Back up and restore the server](back-up-and-restore.md)
- [Server environment variables](../configuration.md#server-environment-variables)
