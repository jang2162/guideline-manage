# Glossary · 용어 대응표

English terms in the source documents and the Korean words the translations use for them.
Product names, commands, file names, setting keys and code stay untranslated.

영어 원본의 용어와 한국어 번역본에서 쓰는 말의 대응표입니다. 제품 이름·명령·파일 이름·설정 키·코드는 번역하지 않습니다.

| English | 한국어 | Note · 설명 |
| --- | --- | --- |
| guideline server | 지침 서버 | The server that holds the source (`guideline-server`) |
| source (guideline content) | 원본 | The guidelines held on a server. `guideline source`, `propose --from` |
| source (a server entry) | 출처 | A named server in `guideline.json`, chosen with `--source <name>` |
| source (of a revision) | 생성 경로 | How a revision was made: `import`, `web`, `revert`, `proposal`, `seed` |
| copy | 사본 | A source file written into a project, in `.guideline/` |
| generated files | 생성물 | What `guideline apply` composes from `.guideline/` for ruler (`.ruler/<stack>/`, `docs/guideline/` …). Git-ignored |
| stack | 스택 | A group of rule files under `rules/<stack>/` |
| domain stack | 도메인 스택 | A stack named `<tool>__<domain>` |
| block | 블록 | One stack, skill, subagent or MCP server |
| block key | 블록 키 | `rules/<stack path>`, `skills/<name>`, `agents/<name>.md`, `mcp/<name>`. `items` of `guideline.json` |
| child stack | 하위 스택 | A stack in a folder inside another stack's folder (`browser/browseros-neo`) |
| bundle stack | 묶음 스택 | A stack that holds only child stacks, no guideline files of its own |
| ancestor | 조상 | The parents of a child stack, up to the top-level stack. Choosing a child stack chooses them |
| skill | 스킬 | |
| subagent | 서브에이전트 | |
| MCP server | MCP 서버 | |
| always-on guideline | 상시 지침 | |
| reference guideline | 참조 지침 | |
| index | 색인 | `.ruler/<stack>/99-reference.md` (generated) |
| management guideline | 관리 지침 | `.ruler/guideline.md` |
| setup doc | 세팅 문서 | `.guideline/rules/<stack>/SETUP.md`, generated into `docs/guideline/<stack>/SETUP.md` |
| authoring rules | 작성 규칙 | `docs/authoring.md` on the server |
| seed | 씨앗 | What an empty server gets as revision 1 |
| revision | 리비전 | |
| proposal | 제안 | |
| override | 바꿈 | `.guideline/overrides/<stack path>/override.md`, `override.d/*.md` |
| to-do | 할 일 | |
| form (pick form) | 폼 | |
| display name | 표시 이름 | `label` |
| category | 분류 | `categories` |
| required blocks | 필요한 블록 | `requires`. Not the same as Fixed (`required`) |
| Fixed (block) | 고정 (블록) | `required` of a source in `guideline.json`: a chosen block that nobody can turn off in a personal selection. Older CLIs and servers show it as Required (필수) |
| Default (block) | 기본 (블록) | A chosen block that is not Fixed: everyone gets it, and anyone can turn it off locally |
| Not used (block) | 사용 안 함 | A block the project does not choose. Anyone can still turn it on locally |
| On / Off | 켬 / 끔 | The personal form's switch for a block that is not Fixed |
| alias | 별칭 | `aliases` in `guideline.json` |
| unit directory | 단위 디렉터리 | A directory with `.ruler/` |
| manifest | 매니페스트 | `guideline.json` |
| lock | 잠금 | `guideline-lock.json` |
| personal scope | 개인 범위 | What one worker adds to or removes from the project's choice with `guideline pick --local`. Never committed |
| personal selection | 개인 선택 | `local.json` in `<git common dir>/guideline/units/<unit key>/` |
| personal copy | 개인 사본 | A copy received for the personal scope, kept in the git common directory |
| common personal selection | 공통 개인 선택 | The personal selection outside any role (`sources` of `local.json`). Every worktree of the clone uses it |
| personal role | 개인 역할 | A named layer on top of the common personal selection (`roles.<name>` of `local.json`). Each worktree uses one, set with `guideline role use` |
| machine defaults | 머신 기본값 | `defaults.json` in the CLI's config folder: pre-checks the personal form, per server |
| git common directory | git 공용 디렉터리 | The `.git` folder that all worktrees of a clone share (`git rev-parse --git-common-dir`) |
| git dir (of a worktree) | git 디렉터리 | A worktree's own git directory (`git rev-parse --git-dir`): `.git/` in the main worktree, `.git/worktrees/<name>/` in a linked one |
| account | 계정 | What a person logs in to the web with. Tokens are for the CLI, agents and the API |
| first setup | 초기 설정 | `/setup`: creates the first account of a server |
| setup key | 설정 키 | In the link of the server log. Works once, for 24 hours |
| second factor | 2단계 인증 | An authenticator app or a passkey, after the password |
| authenticator app, passkey, recovery code | 인증 앱, 패스키, 복구 코드 | |
| recovery link | 복구 링크 | `admin reset-link`: sets a new password |
| previous admin token | 이전 관리자 토큰 | `GUIDELINE_ADMIN_TOKEN` of 0.35 or older, accepted for 90 days after the upgrade |
| read token | 읽기 토큰 | |
| scope | 범위 | `read`, `propose`, `admin` |
| public read | 공개 읽기 | Reading without a login. The first setup or `GUIDELINE_PUBLIC_READ` decides |
| language pack | 언어팩 | |
| marker | 표지 문구 | |
| admin web | 관리자 웹 | |
