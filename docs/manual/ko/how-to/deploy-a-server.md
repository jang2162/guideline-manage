<!-- source: docs/manual/en/how-to/deploy-a-server.md @ v0.36.0 -->
[English](../../en/how-to/deploy-a-server.md) | **한국어**

# 지침 서버 배포하기

지침 서버(`guideline-server`)를 Docker Compose 로 배포하고 지침을 채우는 방법입니다.
팀을 위해 서버를 운영하는 사람을 위한 문서입니다.

## Docker Compose 로 배포하기

저장소 루트의 `compose.yaml` 이 `server/Dockerfile` 로 서버 이미지를 빌드합니다.
빌드할 때 npm 에서 패키지를 받으므로, 이미지를 빌드하는 컴퓨터가 `registry.npmjs.org` 에 접속할 수 있어야 합니다. 떠 있는 서버는 접속하지 않습니다.
PostgreSQL도 함께 띄웁니다. 데이터는 Docker 볼륨 `pgdata`에, 백업은 `DATA_HOST_DIR`에 둡니다.

```bash
git clone https://github.com/jang2162/guideline-manage.git
cd guideline-manage
cp .env.example .env
```

`.env` 는 [서버 환경 변수](../configuration.md#서버-환경-변수)대로 채우세요.

1. 서버에 `DATA_HOST_DIR` 을 만들고 uid 1000 에게 넘기세요.

   ```bash
   sudo chown 1000:1000 <DATA_HOST_DIR>
   ```

2. 서버의 비밀 값 둘을 만들어 `.env`에 추가하세요. 이 값으로 로그인하지는 않습니다. 각각의 쓰임은 [비밀 값 둘 보관하기](#비밀-값-둘-보관하기)에 있습니다.

   ```bash
   printf 'AUTH_SECRET=%s\n' "$(openssl rand -base64 32)"
   printf 'SECRET_ENCRYPTION_KEYS=k1:%s\n' "$(openssl rand -base64 32)"
   ```

3. DB 비밀번호를 만들어 `.env`의 `POSTGRES_PASSWORD`에 넣으세요.

   ```bash
   openssl rand -hex 24
   ```

4. 서버를 빌드하고 띄우세요.

   ```bash
   docker compose up -d --build
   ```

   로그(`docker compose logs`)에 `guideline-server listening on port 3000` 이 나옵니다. 빈 DB 면 `seeded the empty server with <언어> guidelines (r1)` 도 나옵니다.
5. 로그의 링크로 [초기 설정을 마치세요](#초기-설정-마치기).

TLS 와 리버스 프록시는 서버의 기존 구성에 맡기세요.
리버스 프록시 뒤에 두면 `TRUST_PROXY`에 [프록시의 주소를 적으세요](#프록시의-주소-적기). 프록시가 같은 호스트의 Docker 에서 돌면 [Docker 로 도는 리버스 프록시 뒤에 두기](#docker-로-도는-리버스-프록시-뒤에-두기)를 보세요.

`backup`, `migrate`, `grant`는 DB를 준비하고 코드 0으로 끝납니다. 정상입니다.
나중에 새 버전으로 바꿀 때는 [서버와 CLI 업데이트](upgrade.md)를 보세요. 이전 서버가 도는 동안 새 버전을 먼저 검사합니다.

서버가 뜨지 않으면 로그의 첫 줄이 이유입니다. [문제 해결](../troubleshooting.md#서버가-뜨지-않음)을 보세요.

### 초기 설정 마치기

새 서버에는 계정이 없습니다. 초기 설정을 마칠 때까지 아무에게도 지침을 보이지 않습니다.

1. 로그에서 링크를 찾으세요. 24시간 안에 한 번만 쓸 수 있습니다.

   ```bash
   docker compose logs server
   ```

   ```text
   guideline needs its first setup.
   Open this link within 24 hours. It works once.

     https://guideline.example.com/setup#XXXXX-XXXXX-XXXXX-XXXXX
   ```

   `GUIDELINE_LANG=ko`면 한국어로 나옵니다. 만료됐으면 `docker compose exec server guideline-server setup key`로 새로 발급하세요.
2. 링크를 여세요. 조직 이름을 입력하고, 로그인하지 않은 방문자를 **차단**할지(미리 골라져 있습니다) **지침 읽기 허용**으로 둘지 고르세요.
3. 로그인 방식을 고르세요.
   - **비밀번호**: 2단계 인증은 각자 켤 수 있습니다.
   - **비밀번호와 2단계 인증**: 모든 사용자가 인증 앱이나 패스키를 등록해야 합니다.
4. 관리자 계정을 만들고 **설정 완료**를 누르세요.

초기 설정을 마치기 전에는 로그를 볼 수 있는 사람이 첫 계정을 만들 수 있습니다. 서버를 띄우고 바로 마치세요.

### 로그인 없이 읽을 수 있는 사람

웹 화면, 읽기 API, CLI의 `pick`·`update`·`list`에 적용됩니다. 편집, 제안, 토큰에는 언제나 로그인이나 토큰이 필요합니다.

| `GUIDELINE_PUBLIC_READ` | 새 서버 | 0.35 이하에서 업데이트한 서버 |
| --- | --- | --- |
| `1` 또는 `0` | 이 값을 따릅니다. 초기 설정은 묻지 않고 알립니다 | 이 값을 따릅니다 |
| 없음 | 초기 설정에서 고른 대로 | 그대로입니다. 이 값이 없던 서버는 공개였습니다 |

나중에 바꾸려면 `.env`에 `GUIDELINE_PUBLIC_READ`를 적고 `docker compose up -d`로 다시 띄우세요. 그 줄을 다시 지우면 마지막 상태가 남습니다.

### 계정과 잃어버린 비밀번호

서버에서 실행하세요.

| 명령 | 하는 일 |
| --- | --- |
| `docker compose exec server guideline-server admin create <사용자 이름>` | 관리자를 더 만듭니다. 비밀번호를 묻습니다 |
| `docker compose exec server guideline-server admin list` | 계정 목록을 보입니다 |
| `docker compose exec server guideline-server admin reset-link <사용자 이름>` | 새 비밀번호를 정하는 링크를 출력합니다. 24시간 안에 한 번만 쓸 수 있습니다 |
| `docker compose exec server guideline-server admin reset-link <사용자 이름> --reset-2fa` | 위와 같고, 링크를 쓰면 인증 앱, 복구 코드, 패스키도 삭제합니다. 모두 잃은 사람에게 씁니다 |
| `docker compose exec server guideline-server admin sign-in-policy password-and-second-factor` | 모두에게 2단계 인증을 요구합니다. `password`를 주면 요구하지 않습니다. 도는 서버가 10초 안에 따릅니다 |

- 2단계 인증을 요구하면 등록하지 않은 사람은 등록만 할 수 있습니다. 비밀번호를 아는 사람이 먼저 등록할 수 있으니 바로 로그인하게 하세요. 명령이 그 이름들을 보입니다.
- 비밀번호, 인증 앱, 패스키, 복구 코드는 각자 웹 위쪽의 자기 이름을 눌러 바꿉니다.

### 비밀 값 둘 보관하기

| 설정 | 바꾸거나 잃으면 |
| --- | --- |
| `AUTH_SECRET` | 모두 로그아웃됩니다. 그 밖에 잃는 것은 없습니다 |
| `SECRET_ENCRYPTION_KEYS` | 인증 앱의 코드를 쓸 수 없습니다. 패스키와 복구 코드는 계속 쓸 수 있고, `admin reset-link --reset-2fa`로 새로 시작할 수 있습니다 |

사본을 서버 밖에 보관하세요. 자동 백업에는 들어 있지 않습니다.

`SECRET_ENCRYPTION_KEYS`를 바꾸려면 새 키를 앞에 더하고(`k2:<새 키>,k1:<옛 키>`) `docker compose up -d`로 다시 시작한 뒤 `docker compose exec server guideline-server secrets renew`를 실행하세요. `docker compose restart`는 바뀐 `.env`를 읽지 않습니다. 새 키의 이름(`k2`)과 `Signing in no longer needs the old keys.`가 나온 뒤에 옛 키를 삭제하세요.

### 프록시의 주소 적기

서버는 틀린 비밀번호를 방문자마다 셉니다. 프록시 뒤에서는 프록시의 주소만 보이므로 한 사람의 실수로 다른 사람이 막힐 수 있습니다. `TRUST_PROXY`에는 서버가 `X-Forwarded-For`를 믿을 프록시를 적습니다.

- 주소나 대역을 쉼표로 나눠 적으세요. 예: `172.18.0.0/16`
- Docker로 도는 프록시는 이 명령으로 네트워크의 대역을 확인하세요: `docker network inspect <네트워크> --format '{{range .IPAM.Config}}{{.Subnet}} {{end}}'`
- `uniquelocal`은 사설 대역 전부, `loopback`은 이 호스트를 뜻합니다.

> [!WARNING]
> 프록시 말고는 서버에 접속하지 않는 대역만 적으세요. 같은 대역의 다른 클라이언트는 주소를 속일 수 있습니다.

### Docker 로 도는 리버스 프록시 뒤에 두기

`compose.yaml` 은 호스트에 포트를 엽니다. 프록시가 같은 호스트의 컨테이너면 둘을 한 Docker 네트워크에 두고 그 포트를 닫으세요.
달라지는 것만 `compose.yaml` 옆의 `compose.override.yaml` 에 쓰세요. git 이 무시하는 파일이라 서버에만 남습니다.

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

1. `docker network ls` 로 프록시의 네트워크 이름을 찾아 `.env` 에 `PROXY_NETWORK` 로 넣으세요. 서버를 띄우기 전에 그 네트워크가 있어야 합니다.
2. `.env`의 `TRUST_PROXY`에 그 네트워크의 대역을 적으세요. [프록시의 주소 적기](#프록시의-주소-적기)를 보세요.
3. 두 파일을 함께 검사하세요. 아무것도 나오지 않으면 맞습니다.

   ```bash
   docker compose -f compose.yaml -f compose.override.yaml config --quiet
   ```

4. 두 파일을 이 순서로 주어 서버를 띄우세요.

   ```bash
   docker compose -f compose.yaml -f compose.override.yaml up -d --build
   ```

5. 프록시가 `server` 컨테이너의 3000 포트를 보게 하세요.

> [!WARNING]
> `-f` 를 주면 Compose 는 적은 파일만 읽습니다. 두 번째 `-f` 를 빠뜨리면 서버가 호스트 포트를 연 채로, 프록시 네트워크 밖에서 뜹니다.

### Git 저장소에서 배포하기

Git 저장소에서 Compose 파일을 바로 배포하는 도구도 같은 방식으로 씁니다.
예를 들어 Komodo Git Repo Stack 은 이렇게 둡니다.

| 설정 | 값 |
| --- | --- |
| Source | `github.com` 의 저장소 `jang2162/guideline-manage`, 브랜치 `main` |
| File Paths | `compose.yaml`, override 파일을 쓰면 그 뒤에 `compose.override.yaml`. Komodo 는 여기 적은 파일만 이 순서로 읽습니다 |
| Environment | `.env.example` 의 변수. override 파일을 쓰면 `PROXY_NETWORK` 도 넣습니다. `AUTH_SECRET`, `SECRET_ENCRYPTION_KEYS`, `POSTGRES_PASSWORD`는 비밀 변수에 둡니다 |
| Pre Deploy | `sh scripts/preflight.sh -p <Stack 이름>`. override 파일을 쓰면 File Paths와 같은 `-f` 옵션도 적으세요. `docker compose up`은 이전 서버를 먼저 내리고 새 서버를 띄우므로, 먼저 검사해야 이전 서버가 도는 동안 잘못을 찾습니다. 검사가 실패하면 배포는 거기서 멈춥니다 |
| Ignore Services | `backup`, `migrate`, `grant`. 일을 마치면 끝나는 서비스입니다 |
| Webhook | 끔. CLI 만 바꾼 커밋에도 서버가 다시 빌드되기 때문입니다 |

Stack의 이름을 바꾸지 마세요. DB 볼륨 이름의 일부입니다.
Komodo 는 override 파일을 만들어 주지 않습니다. Komodo 가 저장소를 클론한 디렉터리에 직접 쓰세요.
다시 클론하면 그 디렉터리가 지워집니다. Stack 을 다시 만들거나 저장소를 바꿨으면 배포하기 전에 파일을 다시 두세요.

## 지침 채우기

새 서버에는 씨앗만 있습니다. 작성 규칙 `docs/authoring.md` 와 씨앗 스킬 `guideline-sync`·`guideline-export` 입니다.
다음 중 한 가지로 지침을 채우세요.

- **웹에서:** 목록에서 **추가**로 블록을 만들고 블록 상세의 **새 파일**로 채웁니다.
- **API 로:** **토큰** 화면에서 발급한 범위 `admin` 토큰으로 제안 API 에 `apply: true` 를 주어 한꺼번에 올립니다. 요청 하나에 변경 500개·20MB 까지입니다.

  ```bash
  curl -s -X POST http://localhost:3000/api/v1/orgs/default/proposals \
    -H "Authorization: Bearer $GUIDELINE_TOKEN" -H 'Content-Type: application/json' \
    -d '{"title":"first fill","apply":true,"changes":[{"path":"rules/base/00-agent.md","text":"---\nload: always\n---\n\n# Agent\n","base":null}]}'
  ```

- **옛 문서 저장소 클론에서:** 씨앗과 같은 경로가 충돌하지 않도록 먼저 `GUIDELINE_SEED=off` 로 빈 서버를 띄웁니다. 그다음 클론의 `rules/`·`skills/`·`agents/`·`mcp/`·`docs/authoring.md` 를 위처럼 API 로 올립니다.

원본이 따라야 할 작성 규칙은 서버의 `docs/authoring.md` 에 있습니다.

## Docker 로 로컬에서 띄우기

```bash
cp .env.example .env    # fill in AUTH_SECRET, SECRET_ENCRYPTION_KEYS, PUBLIC_URL=http://localhost:3000, DATA_HOST_DIR, POSTGRES_PASSWORD
docker compose up --build
```

Docker 없이 띄우는 법은 [시작하기](../getting-started.md#2-지침-서버-띄우기)를 보세요.

## 다음 문서

- [서버와 CLI 업데이트](upgrade.md)
- [서버 백업과 복구](back-up-and-restore.md)
- [서버 환경 변수](../configuration.md#서버-환경-변수)
