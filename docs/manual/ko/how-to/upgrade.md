<!-- source: docs/manual/en/how-to/upgrade.md @ v0.35.0 -->
[English](../../en/how-to/upgrade.md) | **한국어**

# 서버와 CLI 업데이트

지침 서버와 `guideline` CLI 를 새 버전으로 업데이트하고, 버전에 따라 손으로 해야 하는 일을 정리합니다.
새 릴리스로 옮기는 서버 운영자와 CLI 사용자를 위한 문서입니다. 버전마다 바뀐 내용은 [CHANGELOG.md](../../../../CHANGELOG.md)(영어)에 있습니다.

## 서버 업데이트

1. 새 릴리스를 받으세요.

   ```bash
   git pull                    # or: git checkout v<version>
   ```

2. 새 버전이 뜰 수 있는지 검사하세요. 도는 서버는 건드리지 않습니다. 이미지도 미리 빌드해 3단계가 짧아집니다.

   ```bash
   sh scripts/preflight.sh
   ```

   Compose 파일이나 프로젝트 이름을 따로 적어 쓰면 같은 옵션을 넘기세요. 예: `sh scripts/preflight.sh -p guideline -f compose.yaml -f compose.override.yaml`
3. `ready to deploy`가 나오면 다시 띄우세요.

   ```bash
   docker compose up -d --build
   ```

> [!WARNING]
> 검사를 건너뛰지 마세요. `docker compose up`은 이전 서버를 먼저 내리고 새 서버를 띄웁니다. 그때 잘못을 발견하면 서버가 없는 상태가 됩니다.

`migrate`가 서버보다 먼저 DB를 업데이트합니다.
서버가 뜨지 않으면 [문제 해결](../troubleshooting.md#서버가-뜨지-않음)을 보세요.

### 0.35 이하에서 업데이트할 때: 관리자 토큰 대신 계정을 씁니다

이제 웹에는 관리자 토큰 대신 계정으로 로그인합니다. 지침, 프로젝트, 발급한 토큰은 바뀌지 않습니다. `GUIDELINE_ADMIN_TOKEN`의 값은 업데이트한 뒤 90일 동안 토큰으로 계속 쓸 수 있어 CLI와 에이전트가 멈추지 않습니다. CLI는 서버보다 먼저 업데이트해도, 나중에 업데이트해도 됩니다.

1. `.env`에 새 설정을 추가하세요. `GUIDELINE_ADMIN_TOKEN`은 지우지 마세요. 새 서버가 처음 시작할 때 한 번 읽습니다. `GUIDELINE_TRUST_PROXY`와 `GUIDELINE_PUBLIC_READ`도 두세요. 되돌릴 때 0.35가 씁니다.

   ```bash
   grep -q '^AUTH_SECRET=.' .env || printf '\nAUTH_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env
   grep -q '^SECRET_ENCRYPTION_KEYS=.' .env || printf '\nSECRET_ENCRYPTION_KEYS=k1:%s\n' "$(openssl rand -base64 32)" >> .env
   grep -q '^TRUST_PROXY=.' .env || printf '\nTRUST_PROXY=%s\n' '172.16.0.0/12' >> .env
   grep -q '^GUIDELINE_TRUST_PROXY=.' .env || printf '\nGUIDELINE_TRUST_PROXY=0\n' >> .env
   ```

   `172.16.0.0/12`는 대부분의 Docker 네트워크를 포함합니다. 내 네트워크를 확인하는 방법은 [프록시의 주소 적기](deploy-a-server.md#프록시의-주소-적기)에 있습니다. 프록시가 없으면 마지막 두 줄을 빼세요. 이미 값이 있는 키는 건너뛰므로 다시 실행해도 됩니다. 새 `.env`의 사본을 보관하세요.
2. 새 릴리스를 받고 위의 검사를 실행하세요. 이전 서버가 도는 동안 형식이 틀린 값을 찾습니다.

   | 출력 | 할 일 |
   | --- | --- |
   | `required variable … is missing a value`, `… is not set` | 그 키가 `.env`에 없습니다. 1단계를 다시 하세요 |
   | `… must be …`, `… must look like …` | 값의 형식이 틀렸습니다. `.env`에서 고치세요 |
   | `note: GUIDELINE_ADMIN_TOKEN is empty …` | 이전 값을 다시 넣고 계속하세요. 그러지 않으면 이 토큰을 쓰는 CLI와 에이전트가 모두 거절됩니다 |
   | `note: GUIDELINE_TRUST_PROXY is no longer used …` | 할 일이 없습니다. 되돌릴 때를 위해 둡니다 |

3. `docker compose up -d --build`로 다시 띄우고 로그를 확인하세요.

   ```bash
   docker compose logs backup migrate server
   ```

   `backup`의 로그는 `saved /backups/before-0.36.0.dump`로 끝납니다. [업데이트 전 백업](back-up-and-restore.md#업데이트-전-백업)입니다. `server`의 로그에는 관리자 토큰이 만료되는 날짜가 나옵니다. 백업이 실패하면 업데이트는 거기서 멈추고 DB는 그대로입니다. 원인을 해결하거나 되돌릴 때까지 서버는 내려가 있습니다.
4. `PUBLIC_URL`을 열고 **로그인**을 누르세요. 현재 관리자 토큰을 입력하고 [로그인 방식](deploy-a-server.md#초기-설정-마치기)을 고른 뒤 계정을 만드세요. 로그인해 있던 사람은 모두 다시 로그인해야 합니다.
5. **토큰**을 여세요. 관리자 토큰을 쓰는 곳마다 새 토큰을 발급해 교체하세요. 이전 토큰을 마지막으로 쓴 시각이 화면에 보입니다. 쓰는 곳이 없으면 폐기하세요.
6. 되돌릴 일이 없으면 `.env`에서 `GUIDELINE_ADMIN_TOKEN`과 `GUIDELINE_TRUST_PROXY`를 지우세요.

그 밖에 바뀌는 것:

- **로그인 없이 읽을 수 있는지는 그대로입니다.** `GUIDELINE_PUBLIC_READ`가 없던 서버는 공개였고, 계속 공개입니다. [로그인 없이 읽을 수 있는 사람](deploy-a-server.md#로그인-없이-읽을-수-있는-사람)을 보세요.
- **웹 로그인과 `guideline login`의 승인은 계정으로만 합니다.** 이전 관리자 토큰은 API와 CLI에서 쓸 수 있습니다.
- **`guideline login`이 확인 코드를 보이고**, 웹 화면에도 같은 코드가 보입니다. 이전 CLI로도 로그인할 수 있습니다. 그때는 견줄 코드가 없다고 화면이 알립니다.
- **새 리비전과 제안에는 계정 이름이 남습니다.** 이전 기록의 이름은 그대로입니다.

#### 0.35로 되돌리기

전에 쓰던 버전을 체크아웃하고 띄우세요. 백업은 필요하지 않습니다. 데이터, 관리자 토큰, 발급한 토큰을 모두 계속 쓸 수 있고, 0.36에서 발급한 토큰도 됩니다. 만든 계정은 다시 업데이트하면 그대로 있습니다. 새로 추가한 키는 `.env`에 두세요. 0.35는 읽지 않고, 나중에 인증 앱에 같은 키가 필요합니다.

```bash
git checkout v0.35.0
docker compose up -d --build
```

- Compose가 `TRUST_PROXY was renamed`로 멈추면 `GUIDELINE_TRUST_PROXY`를 `0`이나 `1`로 추가하고 다시 실행하세요. 도는 서버는 건드리지 않습니다.

> [!WARNING]
> 0.35에는 계정이 없습니다. 2단계 인증을 필수로 골랐더라도, 0.35가 도는 동안에는 관리자 토큰을 가진 사람이 관리자 웹을 열 수 있습니다. 또 0.35는 로그인 없이 읽을 수 있는지를 `GUIDELINE_PUBLIC_READ`만 보고 정하고, 이 값이 없으면 공개합니다. 닫아 둔 서버라면 되돌리기 전에 `.env`에 `GUIDELINE_PUBLIC_READ=0`이 있는지 확인하세요.

### 0.34 이하에서 업데이트할 때: 데이터를 PostgreSQL로 옮깁니다

[위 절](#035-이하에서-업데이트할-때-관리자-토큰-대신-계정을-씁니다)의 단계도 함께 하세요. 한 번 다시 띄우면 둘 다 됩니다.

서버가 데이터를 PostgreSQL에 둡니다. PostgreSQL은 `compose.yaml`이 띄웁니다. 리비전 번호, 파일, 해시, 제안, 발급한 토큰은 그대로라 프로젝트와 CLI는 고칠 것이 없습니다.

1. `openssl rand -hex 24`로 비밀번호를 만들어 `.env`에 `POSTGRES_PASSWORD`로 넣으세요. 없으면 Compose가 도는 서버를 건드리기 전에 멈춥니다.
2. 새 릴리스를 받고 위의 검사를 실행하세요. `guideline.db`를 읽어 옮길 수 있는지 알려 줍니다.
3. `DATA_HOST_DIR`을 다른 디스크에 복사하세요.
4. `docker compose up -d --build`로 다시 띄우세요. `migrate`가 백업을 만들고, 데이터를 한 번에 옮기고, 모든 테이블과 파일을 원본과 비교합니다. 하나라도 다르면 아무것도 저장하지 않고 서버도 뜨지 않습니다.

   ```bash
   docker compose logs migrate      # every table says "same"
   ```

- `compose.override.yaml`과 프록시는 고칠 것이 없습니다. `server`의 `volumes`를 `!override`로 바꾼 파일만 예외이고, 검사가 알려 줍니다.
- `guideline.db`는 데이터 폴더에 그대로 남고 더는 쓰지 않습니다. 되돌리지 않을 것이 분명해질 때까지 두세요.
- Compose 프로젝트나 Stack의 이름을 바꾸지 마세요. DB 볼륨 이름의 일부입니다.
- Docker 없이 도는 서버는 `DATABASE_URL`을 정하고 `guideline-server migrate`를 실행하세요.

#### 0.34로 되돌리기

[0.35로 되돌리기](#035로-되돌리기)의 설정과 주의는 0.34에도 해당합니다.

업데이트한 뒤 저장한 것이 없으면 `v0.34.0`을 받아 `docker compose up -d --build`를 실행하세요. `guideline.db`가 그대로 있습니다.

저장한 것이 있으면 0.34가 여는 파일로 내보내세요. 이전 릴리스를 받기 전에 실행하세요.

```bash
docker compose stop server
docker compose run --rm migrate backup --out /data/back-to-0.34.db
mkdir <DATA_HOST_DIR>/before-0.35
mv <DATA_HOST_DIR>/guideline.db* <DATA_HOST_DIR>/before-0.35/
mv <DATA_HOST_DIR>/back-to-0.34.db <DATA_HOST_DIR>/guideline.db
git checkout v0.34.0
docker compose up -d --build
```

`POSTGRES_PASSWORD`와 볼륨 `pgdata`는 그대로 두세요.

**다시 업데이트하려면** 새 릴리스를 받고 0.34에서 저장한 것을 옮기세요. PostgreSQL의 데이터를 먼저 백업합니다.

```bash
docker compose stop server
docker compose run --rm --build migrate restore /data/guideline.db
docker compose up -d --build
```

### 0.33 이하에서 업데이트할 때: 이름이 바뀐 설정

서버 설정 다섯 개의 이름이 바뀌었습니다. 값은 그대로입니다.

| 0.34 전 | 0.34 부터 |
| --- | --- |
| `ADMIN_TOKEN` | `GUIDELINE_ADMIN_TOKEN` |
| `PUBLIC_READ` | `GUIDELINE_PUBLIC_READ` |
| `TRUST_PROXY` | `GUIDELINE_TRUST_PROXY`. 0.36부터 다시 `TRUST_PROXY`이고, 값은 `0`이나 `1` 대신 주소입니다 |
| `BACKUP_KEEP` | `GUIDELINE_BACKUP_KEEP` |
| `DATA_DIR`(Docker 없이) | `GUIDELINE_DATA_DIR` |

1. 데이터 폴더를 백업하세요.

   ```bash
   docker compose stop
   sudo cp -a <DATA_HOST_DIR> <DATA_HOST_DIR>-before-0.34
   docker compose start
   ```

2. `.env` 에 있는 옛 이름마다 새 이름을 같은 값으로 추가하세요. 대부분은 `ADMIN_TOKEN` 하나뿐입니다. 토큰을 새로 만들지 마세요.
3. 새 릴리스를 받아 띄우세요.

   ```bash
   docker compose up -d --build
   ```

   새 이름이 없는 옛 이름이 있으면 Compose 가 떠 있는 서버를 건드리기 전에 새 이름을 알리고 멈춥니다. 추가하고 명령을 다시 실행하세요.
4. 새 버전이 잘 되면 `.env` 에서 옛 이름을 지우세요. Docker Compose 는 새 이름이 있으면 `.env` 의 옛 이름을 무시합니다. Docker 없이 띄우면 두 이름의 값이 같을 때만 서버가 뜨고, 값이 다르거나 새 이름이 없으면 새 이름을 알리고 멈춥니다.

> [!WARNING]
> `compose.override.yaml` 의 `environment:` 에 이 이름을 적었다면 거기서도 바꾸세요. Compose 는 이 자리를 검사하지 않습니다. 새 이름의 값과 같으면 서버가 뜨고, 값이 다르거나 새 이름이 없으면 새 서버가 로그에 새 이름을 알리고 멈춥니다. `scripts/preflight.sh` 는 띄우기 전에 이것을 찾습니다.

**0.33.1 로 되돌리려면** 지운 옛 이름을 다시 적고 옛 릴리스를 띄우세요. DB 가 같아 잃는 것이 없습니다.

```bash
git checkout v0.33.1
docker compose up -d --build
```

**0.34의 다른 변경:**

- CLI와 서버는 어느 쪽을 먼저 업데이트해도 됩니다. CLI 0.24~0.33은 0.34 서버에서, CLI 0.34는 이전 서버에서 동작합니다.
- API를 직접 부르는 스크립트는 1.0.0 전까지 이전 주소 그대로 동작합니다. 새 주소는 [서버 API](../reference.md#서버-api)에 있습니다.
- 서버 로그는 JSON 한 줄씩입니다.

### 0.32 이하에서 업데이트할 때: 옛 웹 화면 삭제

- **`WEB_UI` 설정이 없어졌습니다.** `.env` 에서 지워도 됩니다. 남아 있으면 서버가 시작할 때 쓰지 않는다고 로그에 한 번 적고 그대로 뜹니다. `WEB_UI=classic` 으로 쓰던 서버도 새 화면을 보입니다.
- **한국어 서버와 CLI 의 문구가 바뀝니다.** 명령, 옵션, `--json` 의 키와 값, 종료 코드는 그대로입니다. 출력 글자를 읽는 스크립트가 있으면 `--json` 으로 바꾸세요.
- **새 화면에 문제가 있으면 0.32.1 로 되돌리세요.** DB 스키마가 같아 데이터를 옮길 일이 없습니다. `WEB_UI=classic` 도 0.32.1 에서는 다시 됩니다.

  ```bash
  git checkout v0.32.1
  docker compose up -d --build
  ```

### 0.31 이하에서 업데이트할 때: 새 웹 화면

- **이미지를 빌드하는 컴퓨터가 `registry.npmjs.org` 에 접속할 수 있어야 합니다.** 접속하지 못하면 빌드가 실패하고 옛 컨테이너가 그대로 돕니다.
- **웹 화면과 고르기 폼의 모양이 바뀝니다.** 주소·API·CLI 는 그대로입니다. 업데이트하는 동안 열려 있던 폼은 새로 고치거나 `pick` 을 다시 실행하세요.
- **Docker 없이 띄우면** 서버를 띄우기 전에 `pnpm install && pnpm build:ui` 를 실행하세요.

## CLI 업데이트

```bash
npm install -g guideline-manage
```

- 서버는 0.12.0 보다 낮은 CLI 를 「CLI를 업데이트해야 합니다」 로 거부합니다.
- 공개 서버에서 토큰 없이 받으려면 CLI 0.16 이상이어야 합니다. 0.15 CLI 는 토큰이 없으면 서버에 묻기 전에 멈춥니다.
- 폼을 쓰려면 **CLI 와 서버를 함께 0.24 이상으로 업데이트하세요.** 폼은 파일이 아니라 스택 단위로 고르고 `guideline.json` 을 버전 3 으로 씁니다. 0.24 서버는 옛 CLI 의 폼을 426 으로 거절합니다. 메시지는 「guideline CLI를 0.24.0 이상으로 업데이트하세요」 또는 「Update the guideline CLI to 0.24.0 or newer」 입니다(서버 언어를 따릅니다). 0.24 CLI 는 서버가 옛날인 출처를 건너뜁니다(「서버가 CLI 보다 옛날」, 종료 코드 1). 갱신·상태·제안은 서버를 업데이트하지 않아도 됩니다.
- `guideline pick --local`(개인 범위)과 고르기 폼의 **고정** 표시(0.28 전에는 **필수**)도 0.24 서버가 필요합니다. 옛 서버는 개인 폼을 몰라 `pick --local` 이 「지침 서버가 이전 버전이라 pick --local을 사용할 수 없습니다」 으로 그 폼을 취소합니다(종료 코드 1).
- 새 CLI 로 처음 `pick` 이나 `update` 를 한 뒤 `guideline.json` 을 커밋하세요. 버전 3(블록 키)으로 다시 쓰입니다. 옛 CLI 는 읽지 못합니다(CLI 언어에 따라 「version 이 1 이나 2 가 아님」 또는 「version is not 1 or 2」).
- **서버도 CLI 와 함께 다시 배포하세요.** 고르기 폼의 스크립트(0.31 까지는 `/static/selection.js`)는 서버가 내주는데, 0.24 부터는 `.guideline/` 에 남은 스킬·서브에이전트·MCP 서버를 맞는 단계에 보입니다. 옛 서버는 엉뚱한 단계에 보입니다.
- **개인 역할은 버전 2 파일을 씁니다.** 0.24.0 보다 새 CLI 의 첫 `guideline pick --local`(또는 `guideline role remove`)은 `local.json` 을 버전 2 로 씁니다. 머신 기본값 저장은 `defaults.json` 을 버전 2 로 씁니다. 0.24.0 CLI 는 그것을 읽지 못합니다: 그 `apply`·`update`·`status` 는 프로젝트 선택만으로 조합합니다(`local-bad` 할 일). 그 `pick --local` 은 종료 코드 1 로 멈춥니다. 그 파일을 함께 쓰는 모든 워크트리와 머신의 CLI 를 업데이트하세요. 버전 1 파일도 그대로 읽습니다.
- 0.28 부터 고르기 폼은 블록마다 **사용 안 함 · 기본 · 고정** 을 고르고, 개인 폼은 블록을 **켬**·**끔** 으로 고릅니다. 바뀐 것은 화면뿐입니다. `guideline.json`·`local.json`·폼 API 는 그대로라 0.24 이상 CLI 와 서버는 어떻게 섞여도 함께 돕니다. 폼은 서버가 내주므로 새 화면을 보려면 서버를 다시 배포하세요.
- 역할 폼(`pick --local --role`)은 0.24 서버에서도 동작하며, 보통의 개인 폼으로 보입니다. 역할 부제와 「내 공통 선택」 표시(0.28)를 보려면 서버를 다시 배포하세요.
- 0.20 이상 CLI 는 옛 서버에서도 동작합니다. 옛 서버는 `whoami` 가 404 라서 `guideline propose` 는 예전처럼 제안으로 보내고, `status`·`login` 은 토큰 범위를 보이지 않습니다. 옛 CLI 는 0.20 서버에서 예전과 같습니다.

## `.guideline/` 배치로 프로젝트 옮기기

0.24 부터 받은 지침은 `.guideline/` 의 사본이고, ruler 가 읽는 파일(`.ruler/<스택>/`, `.ruler/guideline.md`, `.ruler/ruler.toml`, `docs/guideline/`)은 `guideline apply` 가 만드는 생성물이라 git 이 무시합니다.
0.24 이상 CLI 로 처음 `guideline update` 나 `guideline pick` 을 하면 옛 배치로 받은 프로젝트를 옮깁니다.
그때까지 `status`·`propose`·`apply` 는 「이 프로젝트는 아직 옛 배치」 라며 멈춥니다(종료 코드 2).

1. 프로젝트를 함께 쓰는 모든 사람의 CLI 와 서버를 업데이트하세요(`npm install -g guideline-manage`).
2. 작업을 커밋하세요. 옮기면 추적 파일을 다시 쓰므로, 그 디렉터리의 추적 파일에 커밋 안 된 변경이 있으면 「먼저 커밋하거나 stash 하라」 며 멈춥니다. 추적하지 않는 파일은 막지 않습니다.
3. 프로젝트에서 `guideline update` 를 한 번 실행하세요. 서버가 필요합니다. 옮기는 일은 이렇습니다.
   - 받은 사본을 `.guideline/` 에 쓰고, 프로젝트에서 고친 것은 그대로 살립니다(「프로젝트에서 수정됨」 으로 보입니다).
   - 바꿈을 `.ruler/<스택 경로>/` 에서 `.guideline/overrides/<스택 경로>/` 로 옮깁니다.
   - `.ruler/ruler.toml` 의 설정을 `.ruler/ruler.project.toml` 로 옮깁니다. 받은 그대로인 MCP 표는 뺍니다(고친 MCP 표는 남고 `mcp-conflict` 할 일이 나옵니다).
   - 생성물을 조합하고, `.gitignore` 블록을 쓰고, 옛 사본·색인·관리 지침·`docs/guideline/README.md`·`ruler.toml`·옮긴 바꿈을 git 인덱스에서 뺍니다(`git rm --cached`, 파일은 남습니다). 스택 폴더에 직접 둔 프로젝트 파일은 그 자리에 추적된 채로 남습니다.
   - `guideline.json` 을 버전 3 으로 다시 써서 고른 스택의 나머지 파일이 더해집니다(`manifest-v3` 할 일).
   - `guideline-manage` 가 의존성에 있고 `ruler apply` 에 인수가 없으면 `package.json` 의 `prepare` 를 `ruler apply` 에서 `guideline apply` 로 바꿉니다(인수가 있으면 `prepare-manual` 할 일이 나오고 손으로 바꿉니다).
4. `git status` 로 확인하고 한 번에 커밋하세요: `.guideline/`, `guideline.json`, `guideline-lock.json`, `.ruler/ruler.project.toml`, `.gitignore`, `package.json`, 인덱스에서 뺀 옛 사본.
5. `package.json` 이 있으면 CLI 를 프로젝트에 넣어 클론한 뒤 `prepare` 가 생성물을 조합하게 하세요.

   ```bash
   pnpm add -D guideline-manage    # or: npm install -D, yarn add -D, bun add -d
   guideline apply                 # changes prepare from ruler apply to guideline apply
   ```

   `guideline-manage` 가 의존성에 없으면 CLI 는 `prepare` 를 그대로 두고 명령을 담은 `dev-dependency` 할 일을 남기며, 추가할 때까지 `status`·`update` 가 다시 냅니다. 그 전까지 클론이나 새 워크트리의 `prepare` 는 ruler 만 돌아 지침 없는 `AGENTS.md` 를 만듭니다. `package.json` 이 없으면 `apply-hook` 할 일이 나옵니다. 세팅 단계에서 `guideline apply` 를 부르세요(Orca: `orca.yaml` 의 `scripts.setup`).
6. 팀원은 pull 하고 CLI 를 업데이트한 뒤 `guideline apply` 를 실행합니다(`prepare` 가 부르면 `pnpm install` 로 됩니다). 생성물은 git 에 없습니다.
   - 옮긴 커밋을 pull 하면 git 이 더는 추적하지 않는 옛 생성물(`.ruler/<스택>/`, `.ruler/ruler.toml`, `docs/guideline/`)이 작업 트리에서 지워집니다. 바로 `guideline apply` 를 실행하세요. 그 전에 `ruler apply` 만 돌리지 마세요: `.ruler/ruler.toml` 이 없으면 ruler 가 nested 를 끈 채 모든 에이전트 몫을 씁니다.
   - 옛 사본(`.ruler/<스택>/NN-*.md`, `docs/guideline/<스택>/…`)을 고친 미병합 브랜치는 옮긴 커밋을 병합할 때 modify/delete 충돌이 납니다. 그 수정을 `.guideline/<id>` 의 사본(예: 원본 frontmatter 를 담은 `.guideline/rules/<스택>/NN-*.md` — 그 아래 본문을 고칩니다)으로 옮기고, 옛 경로를 지워 충돌을 풉니다.
   - 모노레포에서는 git 루트의 `guideline apply` 가 그 아래 커밋된 단위도 모두 조합합니다.

> [!WARNING]
> **원본의 `ruler` 스택을 고치세요.** 지침 원본에 ruler 를 가르치는 스택(예: `ruler`)이 있으면, `.ruler/` 가 소스이고 `ruler.toml` 이 설정이며 `prepare` 가 `ruler apply` 를 돈다고 적혀 있을 가능성이 큽니다. 그 글은 이 저장소가 아니라 서버에 있고, 새 배치에는 맞지 않습니다. `.guideline/` 에 받은 사본이 있고, `.ruler/<스택>/`·`.ruler/guideline.md`·`ruler.toml` 은 생성물이며, ruler 설정은 `.ruler/ruler.project.toml` 에 두고, `prepare` 는 `guideline apply` 를 돈다고 고치세요. 웹에서 고치거나 `guideline propose` 로 올리세요.

## 이미 돌고 있는 서버의 씨앗 고치기

`guideline-sync`·`guideline-export` 스킬과 작성 규칙(`docs/authoring.md`)은 씨앗입니다.
서버는 빈 DB 로 처음 띄울 때만 씨앗을 씁니다.
아래 버전보다 먼저 띄운 서버에는 옛 글이 남아 있으니 웹에서 직접 고치세요.
`llms.txt` 는 요청마다 새로 만들어서 바로 바뀝니다.

> [!WARNING]
> **0.19 전에 띄운 서버:** `guideline-sync` 스킬에 「추천해서 받기」 절을, 작성 규칙에 「필요한 블록」 절을 추가하세요. 언어팩 `templates/` 의 같은 파일에서 옮겨 오세요.

> [!WARNING]
> **0.20 전에 띄운 서버:** `guideline-export` 스킬의 2번 단계는 사용자가 검토 없이 반영하라고 했을 때만 `--apply` 를 쓰라고 합니다. 이 단계를 「admin 토큰이면 `guideline propose` 가 바로 반영하고, 검토를 받으려면 `--review`」 로 고치세요. 언어팩 `templates/skills/guideline-export/SKILL.md` 를 참고하세요. `guideline-sync` 의 「고친 사본을 원본에 올리기」 행도 같은 방식으로 고치세요.

> [!WARNING]
> **0.21 전에 띄운 서버:** `guideline-sync` 스킬이 `missing-requires` 할 일을 처리하지 못합니다. 그 스킬의 「할 일 처리」 절 첫 줄에 `status` 를 더하고 `missing-requires` 행을 추가하세요. 언어팩 `templates/skills/guideline-sync/SKILL.md` 에서 옮겨 오세요.

> [!WARNING]
> **0.24 전에 띄운 서버:** 작성 규칙에 「하위 스택」 절이 없고, `guideline-sync` 스킬이 하위 스택을 `when` 으로 고르라고 하지 않습니다. 웹에서 언어팩 `templates/` 의 같은 파일에서 옮겨 오세요.
>
> - 작성 규칙: 「하위 스택」 절, 「어디에 쓰는가」 표의 하위 스택 행, 「다른 스택을 바꿀 때」 의 `<스택 경로>/<파일>` 셀과 하위 스택 경고. 또한 「어디에 쓰는가」·「세팅 문서」·「표시 이름」·「하위 스택」·「별칭」 에서 스택이 프로젝트에 놓이는 자리(`.guideline/rules/<스택>/`, 조합하면 `.ruler/<스택>/`·`docs/guideline/<스택>/`).
> - `guideline-sync`: 「추천해서 받기」 1·2 단계의 하위 스택 문장, 「할 일 처리」 에서 `new-file`·`removed-upstream` 행의 `new-file` 삭제(그 할 일은 없어졌습니다)와 `leftover` 행 보강.
> - `.guideline/` 배치를 위한 `guideline-sync`: 옛 배치 전제, 「무엇을 할지」 의 `guideline apply --json` 행, 「할 일 처리」 의 새 종류 `apply`·`root-apply`·`unit-update`·`unit-problem`·`root-ruler-toml`·`no-copy`·`override-unchosen`·`mcp-conflict`·`untracked`·`stray-ruler-output`·`migrated`·`manifest-v3`·`prepare`·`prepare-manual`·`dev-dependency`·`apply-hook`. `mcp-local` 은 지우고, `mcp-build`·`subagents-off`·`nested-off` 행은 `.ruler/ruler.project.toml` 을 가리키고, `alias` 행은 `.guideline/overrides/<새 이름>/` 을 가리키며, 「지킬 것」 은 `.guideline/` 사본과 생성물을 고치지 말라고 합니다.
> - 개인 범위를 위한 `guideline-sync`: 모노레포 하위 디렉터리의 개인 폼에 관한 전제 문장과 「무엇을 할지」 의 개인 행 둘. 「개인 범위」 절: `pick --local`, 작업자 자신의 도구로 `{"add": …, "remove": …}` 추천, 필수 블록. 「할 일 처리」 아래의 `scope: "personal"` 문단과 `setup-personal`·`personal-ignored`·`personal-shadowed`·`personal-revision`·`personal-sync`·`local-bad`·`ruler-leftover`·`override-target`·`unit-write-failed` 행. 이제 `unit-update`·`unit-problem` 행은 git 루트의 `update`·`pick`·`pick --local` 도 말합니다. `removed-upstream` 행의 개인 문장과, 개인 사본을 고치지 않는다는 규칙도 옮기세요. 가장 중요한 것은 `setup-personal` 행입니다: 없으면 에이전트가 개인 스택을 다른 스택처럼 세팅해 커밋되는 파일을 바꿀 수 있습니다.
> - `guideline-export`: 1단계와 예시 표에서 받은 사본의 자리(`.guideline/…`), 바꿈의 자리(`.guideline/overrides/<스택 경로>/`), 프로젝트의 MCP 설정인 `.ruler/ruler.project.toml`.

> [!WARNING]
> **0.25 전에 띄운 서버:** `guideline-sync` 스킬이 개인 역할을 모릅니다. 웹에서 언어팩 `templates/skills/guideline-sync/SKILL.md` 에서 옮겨 오세요: 「무엇을 할지」 의 역할 행, 「개인 범위」 6단계(`pick --local --role`, `guideline role use`), 「할 일 처리」 의 `role-missing`·`role-bad` 행. 없으면 에이전트가 `role-missing`·`role-bad` 에 어떻게 답할지 모릅니다.

> [!WARNING]
> **0.26 전에 띄운 서버:** `guideline-sync` 스킬이 `pick --recommend … --yes`(폼 없이 추천 반영)와 프로젝트 폼의 빼라는 추천을 모릅니다. 웹에서 언어팩 `templates/skills/guideline-sync/SKILL.md` 에서 다음을 옮겨 오세요. 「무엇을 할지」 의 「폼 없이 추천대로 반영」 행. 「추천해서 받기」 3·5단계의 `{"add": …, "remove": …}` 문장과 6단계(사용자가 폼 없이 반영하라고 했을 때만 `--yes`). 「개인 범위」 3단계의 `--yes` 문장. 없으면 에이전트는 계속 폼을 열어 안전합니다. 일부만 옮기면 사용자가 요청하지 않았는데 폼을 건너뛸 수 있습니다.

> **0.27 전에 띄운 서버:** `guideline-sync` 스킬이 `guideline agents` 를 모릅니다. 웹에서 언어팩 `templates/skills/guideline-sync/SKILL.md` 에서 옮겨 오세요: 「무엇을 할지」 의 코딩 에이전트 행, 「할 일 처리」 의 `agents-mismatch`·`agents-unreadable` 행. 없으면 에이전트가 에이전트를 바꾸려고 폼을 띄울 수 있는데, 폼으로는 바꿀 수 없습니다.

> [!WARNING]
> **0.28 전에 띄운 서버:** `guideline-sync` 스킬이 고정 블록을 「필수」 라고 부르고, 역할 폼의 프로젝트 열이 「프로젝트·공통 선택이 받음」 이라고 적습니다. 웹에서 언어팩 `templates/skills/guideline-sync/SKILL.md` 에서 다음을 옮겨 오세요. 「개인 범위」 의 4 단계와 6 단계의 `--role` 문장. 「추천해서 받기」 의 5 단계와 「할 일 처리」 의 `personal-ignored` 행. 없어도 동작은 같고, 에이전트가 옛 화면을 설명할 뿐입니다.

> [!WARNING]
> **0.30 전에 띄운 서버:** `guideline-sync` 스킬이 원본에서 사라진 블록도 빼라고 추천할 수 있다는 것을 모릅니다. 웹에서 언어팩 `templates/skills/guideline-sync/SKILL.md` 에서 옮겨 오세요: 「추천해서 받기」 5 단계, 「할 일 처리」 의 `removed-upstream` 행. 없으면 에이전트는 그 블록을 폼에 맡기고, 그래도 동작합니다.

> [!WARNING]
> **0.33 전에 띄운 한국어 서버:** `guideline-sync`·`guideline-export` 스킬이 CLI 의 옛 문구를 인용합니다. 예: 「로그인 필요」(지금은 「로그인이 필요합니다」), 「이름 충돌」(「이름이 충돌합니다」), 「보내면 바로 반영됨」(「보내면 바로 반영됩니다」). 웹에서 언어팩 `templates/skills/` 의 같은 파일에서 「」 안의 문구를 옮겨 오세요. 옮기지 않아도 에이전트가 뜻으로 알아볼 수 있지만, 문구를 글자로 찾으면 놓칠 수 있습니다.

**0.35 이하에서 띄운 서버:** 지침을 쓰는 규칙의 `<도구>__<도메인>` 예시에 실제 서버처럼 보이는 주소가 있습니다. 규칙은 같습니다. `example.com` 주소로 바꾸려면 웹에서 언어팩 `templates/authoring.md` 의 「표시 이름」 과 「도메인 스택」 예시를 옮겨 오세요.

## 다음 문서

- [서버 백업과 복구](back-up-and-restore.md)
- [문제 해결](../troubleshooting.md)
