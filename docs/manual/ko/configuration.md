<!-- source: docs/manual/en/configuration.md @ v0.36.0 -->
[English](../en/configuration.md) | **한국어**

# 설정

`guideline` CLI 와 지침 서버의 설정을 모두 모았습니다.
설정값을 찾아보는 CLI 사용자와 서버 운영자를 위한 문서입니다.

## CLI 환경 변수

| 이름 | 타입 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `GUIDELINE_SERVER` | URL | 없음 | 지침 서버 주소. `--server` 와 프로젝트의 `guideline.json` 이 없을 때 씁니다 |
| `GUIDELINE_TOKEN` | 문자열 | 없음 | 저장한 토큰 대신 쓸 토큰(CI 등). 출처가 하나일 때만 씁니다 |
| `GUIDELINE_LANG` | 언어 코드 | `en` | CLI 메시지와 프로젝트에 쓰는 글(관리 지침, 색인)의 언어. 한국어는 `ko`. 없으면 CLI 는 `~/.config/guideline/config.json` 의 `lang` 을 읽습니다 |
| `GUIDELINE_LOCALES_DIR` | 경로 | `$XDG_CONFIG_HOME/guideline/locales`, 없으면 `~/.config/guideline/locales` | 사용자 언어팩 폴더 |
| `GUIDELINE_PROJECTS_DIR` | 경로 | 없음 | `pick --new <이름>` 이 프로젝트를 만들 상위 폴더 |

## CLI 파일

| 파일 | 내용 |
| --- | --- |
| `~/.config/guideline/config.json` | CLI 설정. `GUIDELINE_LANG` 이 없을 때 `{ "lang": "ko" }` 로 언어를 정합니다 |
| `~/.config/guideline/credentials.json` | 서버마다 저장한 토큰(권한 600) |
| `~/.config/guideline/defaults.json` | 개인 폼의 머신 기본값, 서버 주소(origin)마다: `{ "version": 2, "servers": { "<origin>": { "add": [블록 키], "remove": [블록 키], "roles": { "<역할>": { "add": [블록 키], "remove": [블록 키] } } } } }`(권한 600). `roles` 는 생략할 수 있고 개인 역할마다 그 기본값을 담습니다. `guideline pick --local` 에서 **내 기본값으로 저장**을 체크하면 쓰고, 그 폼을 미리 체크하는 데만 읽습니다([머신 기본값](reference.md#머신-기본값)). 버전 1 파일도 그대로 읽습니다. 0.24.0 CLI 는 버전 2 를 읽지 못합니다 |

`XDG_CONFIG_HOME` 이 있으면 이 파일들은 `$XDG_CONFIG_HOME/guideline/` 에 있습니다.

## 프로젝트 파일

CLI 가 프로젝트(단위 디렉터리)에서 읽고 쓰는 파일입니다.

| 파일 | 내용 | git |
| --- | --- | --- |
| `guideline.json` | 매니페스트: 출처와 고른 블록(`items`), 에이전트, 별칭 | 커밋 |
| `guideline-lock.json` | 반영 기록: 리비전, 쓴 사본과 해시 | 커밋 |
| `.guideline/rules/`, `.guideline/skills/`, `.guideline/agents/`, `.guideline/mcp/` | 받은 사본(원본 그대로) | 커밋 |
| `.guideline/overrides/<스택 경로>/override.md`, `override.d/*.md` | 프로젝트의 바꿈 | 커밋 |
| `.guideline/management/<출처>.md` | 관리 지침에 붙일 출처의 `docs/management.md` | 커밋 |
| `.ruler/ruler.project.toml` | 프로젝트의 ruler 설정: `default_agents`, `[agents]`, `nested`, `output_path`, 직접 쓴 MCP 서버 | 커밋 |
| `.ruler/*.md`(예: `.ruler/50-project.md`) | 프로젝트 자체의 지침 | 커밋 |
| `.ruler/<스택>/`, `.ruler/guideline.md`, `.ruler/skills/`, `.ruler/agents/`, `.ruler/ruler.toml`, `docs/guideline/` | `guideline apply` 가 `.guideline/` 에서 만든 생성물 | 커밋 안 함: `.gitignore` 에 적힘 |
| `.gitignore` | CLI 가 관리하는 블록 `# START guideline generated files` … `# END guideline generated files` 가 있음 | 커밋 |

생성물은 고치지 마세요. 다음 `guideline apply` 가 덮어씁니다.

`.ruler/ruler.toml` 은 `ruler.project.toml` 에 받은 MCP 서버를 더해 만듭니다.
`ruler.project.toml` 에 직접 쓴 표가 받은 표와 이름이 같으면 직접 쓴 표가 이기고, CLI 가 `mcp-conflict` 할 일을 남깁니다.

개인 범위(`guideline pick --local`)는 파일을 프로젝트 밖, git 공용 디렉터리에 두어 커밋되지 않습니다.

| 파일 | 내용 |
| --- | --- |
| `<git 공용 디렉터리>/guideline/units/<단위 키>/local.json` | 그 단위의 내 개인 선택: 출처마다 더함과 뺌, 그리고 개인 역할마다 그 겹. `{ "version": 2, "sources": { … }, "roles": { "<역할>": { "sources": { … } } } }`. 버전 1 파일도 그대로 읽고, 0.24.0 CLI 는 버전 2 를 읽지 못합니다 |
| `<git 공용 디렉터리>/guideline/units/<단위 키>/.guideline/`, `guideline-lock.json` | 내가 더한 블록의 개인 사본과 그 잠금 |
| `<git 디렉터리>/guideline/role` | 이 워크트리의 개인 역할. `guideline role use` 로 정합니다. `<git 디렉터리>` 는 그 워크트리 자신의 git 디렉터리라 워크트리마다 따로입니다 |
| `<git 공용 디렉터리>/info/exclude` | 단위와 워크트리마다 개인 범위에서만 나온 생성물과 ruler 가 쓰는 에이전트 설정 파일(`.mcp.json` 등)을 적는 블록 |

단위 키는 git 루트 단위면 `%root`, 그 밖은 단위 경로를 URL 인코딩한 것(`packages%2Fapi`)입니다. 자리와 형식은 [개인 범위](reference.md#개인-범위)에 있습니다.

## 서버 환경 변수

저장소 루트의 `.env.example` 에 같은 키가 있습니다.
Docker Compose 는 `.env` 에서 읽습니다.

| 키 | 타입 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `AUTH_SECRET` | 문자열, 필수, 비밀 | 없음 | 로그인 쿠키에 서명합니다. 32자 이상. 이 값으로 로그인하지는 않습니다. 바꾸면 모두 로그아웃됩니다. `openssl rand -base64 32`로 만듭니다 |
| `SECRET_ENCRYPTION_KEYS` | `k1:<32바이트의 base64>`, 필수, 비밀 | 없음 | DB에 있는 인증 앱의 비밀 값을 암호화합니다. `echo "k1:$(openssl rand -base64 32)"`로 만듭니다. [비밀 값 둘 보관하기](how-to/deploy-a-server.md#비밀-값-둘-보관하기)를 보세요 |
| `PUBLIC_URL` | URL, 필수 | 없음 | 사용자가 여는 주소(예: `https://guideline.example.com`). 이 주소가 아닌 곳(서버 IP:포트 등)에서 열면 로그인·저장이 403 입니다 |
| `POSTGRES_PASSWORD` | 문자열, Docker에서 필수, 비밀 | 없음 | `compose.yaml`이 띄우는 PostgreSQL의 비밀번호. `openssl rand -hex 24`로 만듭니다. DB는 처음 만들 때의 비밀번호를 그대로 쓰므로, 이 값만 바꾸면 서버가 뜨지 않습니다 |
| `DATA_HOST_DIR` | 경로, Docker에서 필수 | 없음 | 백업(`backups/`)과 언어팩을 둘 호스트 경로(예: `/data/guideline`). uid 1000이 쓸 수 있어야 합니다. 데이터는 Docker 볼륨 `pgdata`에 있습니다 |
| `HOST_PORT` | 정수 | `3000` | 호스트에 여는 포트(Docker) |
| `GUIDELINE_PUBLIC_READ` | `0` 또는 `1` | 정하지 않음 | `1`이면 지침 보기(웹 화면, 읽기 API, CLI의 `pick`·`update`·`list`)를 로그인·토큰 없이 엽니다. `0`이면 웹은 로그인, API·CLI는 토큰이 있어야 합니다. 정하지 않으면 새 서버는 초기 설정에서 묻고, 업데이트한 서버는 그대로입니다. [로그인 없이 읽을 수 있는 사람](how-to/deploy-a-server.md#로그인-없이-읽을-수-있는-사람)을 보세요 |
| `GUIDELINE_BACKUP_KEEP` | 정수 | `14` | 남길 자동 백업 수(예: `30`) |
| `TRUST_PROXY` | 주소나 대역 | 정하지 않음 | 리버스 프록시 뒤면 프록시의 주소를 쉼표로 나눠 적습니다. 예: `172.18.0.0/16`, 사설 대역 전부는 `uniquelocal`. 로그인과 폼의 횟수 제한을 방문자마다 겁니다. [프록시의 주소 적기](how-to/deploy-a-server.md#프록시의-주소-적기)를 보세요 |
| `GUIDELINE_LANG` | 언어 코드 | `en` | 관리자 웹·API 오류·`/llms.txt`·빈 서버 씨앗의 언어. 한국어는 `ko`. 모르는 코드면 시작 로그에 경고하고 영어로 뜹니다 |
| `GUIDELINE_SEED` | `on` 또는 `off` | `on` | `off` 면 빈 서버에 씨앗을 넣지 않습니다. 옛 문서 저장소 클론을 통째로 옮길 때 씁니다 |
| `GUIDELINE_ADMIN_TOKEN` | 문자열, 비밀 | 없음 | 0.35 이하에서 업데이트한 서버에만 씁니다. 처음 시작할 때 이전 관리자 토큰을 한 번 읽어 90일 동안 토큰으로 더 받습니다. [서버와 CLI 업데이트](how-to/upgrade.md#035-이하에서-업데이트할-때-관리자-토큰-대신-계정을-씁니다)를 보세요 |
| `GUIDELINE_LOCALES_DIR` | 경로 | 데이터 폴더의 `locales/`(Docker 는 `DATA_HOST_DIR/locales/`) | 사용자 언어팩 폴더. Docker 없이 띄울 때만 씁니다. Compose 가 컨테이너에 넘기지 않으므로 Docker 에서는 `DATA_HOST_DIR/locales/` 에 두세요 |
| `DATABASE_URL` | URL, Docker 없이 띄울 때 필수, 비밀 | 없음 | PostgreSQL의 주소(예: `postgres://postgres:guideline@127.0.0.1:54329/guideline`). Compose에서는 저절로 정해집니다. 비밀번호는 `PGPASSWORD`로 따로 줄 수 있습니다 |
| `DATABASE_POOL_MAX` | 정수 | `10` | 서버가 요청에 쓰는 DB 연결의 최대 수. Docker 없이 실행하거나 override 파일로 넘길 때만 됩니다 |
| `GUIDELINE_DATA_DIR` | 경로 | `/data` | Docker 없이 띄울 때 백업과 언어팩을 둘 폴더(예: `./.data`) |
| `PORT` | 정수 | `3000` | Docker 없이 띄울 때 서버가 듣는 포트 |
| `HOST` | 주소 | 모든 주소 | Docker 없이 띄울 때 서버가 듣는 주소(예: `127.0.0.1`) |

- 0.34 전의 이름은 읽지 않습니다. 옛 이름이 있으면 새 이름에 같은 값이 있을 때만 서버가 뜨고, 아니면 새 이름을 알리고 멈춥니다. [서버와 CLI 업데이트](how-to/upgrade.md#033-이하에서-업데이트할-때-이름이-바뀐-설정)를 보세요.
- `node server/bin/guideline-server.js config check` 는 설정을 검사하고 최종 값을 출력합니다. 비밀은 가립니다. Docker 에서는 `docker compose exec server guideline-server config check`로 실행하세요.
- `AUTH_SECRET_FILE`, `SECRET_ENCRYPTION_KEYS_FILE`, `GUIDELINE_ADMIN_TOKEN_FILE`을 쓰면 그 값을 파일에서 읽습니다. Docker 없이 띄우거나, 이 값을 넘기는 override 파일이 있을 때만 씁니다.
- `LOG_LEVEL`(기본 `info`), `LOG_FORMAT`(`json`이나 `pretty`), `OTEL_EXPORTER_OTLP_ENDPOINT`(트레이스를 보낼 주소, 비우면 끔)도 읽습니다. Docker 없이 실행하거나 override 파일로 넘길 때만 됩니다.

운영 로그와 설정 오류는 언어 설정과 상관없이 영어입니다.

## 언어

- `GUIDELINE_LANG` 으로 정합니다. 없으면 CLI 는 `~/.config/guideline/config.json` 의 `lang`(예: `{ "lang": "ko" }`)을 읽습니다. 둘 다 없으면 `en` 입니다. 서버는 환경 변수만 봅니다.
- `ko-KR`·`KO` 처럼 써도 `ko` 로 받습니다.
- CLI 는 자기 프로세스의 값을, 서버는 서버 프로세스의 값을 씁니다. 각각 따로 두세요. 두 언어가 다르면 섞여 보일 수 있습니다. 서버가 보낸 오류 문장과 폼은 서버 언어입니다.
- 서버는 프로세스 하나에 언어 하나로 뜹니다. 화면 안에서 언어를 바꾸는 메뉴는 없습니다.
- 모르는 언어 코드면 경고하고 영어로 동작합니다.
- 다른 언어는 언어팩으로 더합니다. [언어팩 더하기](how-to/add-a-language-pack.md)를 보세요.

## 다음 문서

- [레퍼런스](reference.md)
- [문제 해결](troubleshooting.md)
