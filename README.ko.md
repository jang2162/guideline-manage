<!-- source: README.md @ v0.36.0 -->
[English](README.md) | **한국어**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jang2162/guideline-manage/main/server/static/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/jang2162/guideline-manage/main/server/static/logo-light.svg" width="220" alt="Guideline 로고">
  </picture>
</p>

# guideline-manage

공용 코딩 에이전트 지침을 지침 서버에 두고 ruler 프로젝트로 골라 받는 도구

[![npm](https://img.shields.io/npm/v/guideline-manage)](https://www.npmjs.com/package/guideline-manage)
[![CI](https://img.shields.io/github/actions/workflow/status/jang2162/guideline-manage/ci.yml?branch=main)](https://github.com/jang2162/guideline-manage/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/jang2162/guideline-manage)](LICENSE)

<img src="docs/manual/images/ko/admin-web-stacks.png" width="700" alt="지침 서버의 스택을 분류·짧은 설명과 함께 보여 주는 관리자 웹 목록 화면">

## 소개

코딩 에이전트를 쓰는 팀은 스택별 규칙, 스킬, 서브에이전트, MCP 설정 같은 지침을 프로젝트마다 복사해 둡니다.
사본은 점점 서로 달라지고, 어느 프로젝트가 최신 규칙을 쓰는지 아무도 모르게 됩니다.
guideline-manage 는 원본 하나를 **지침 서버**에 두고, 프로젝트마다 `guideline` CLI 로 필요한 부분만 골라 받게 합니다.
파일 복사나 템플릿 저장소와 달리 프로젝트마다 받은 것을 기록하므로, 갱신해도 프로젝트에서 고친 내용이 남고 그 내용은 검토를 거치는 제안으로 원본에 돌아갑니다.
[ruler](https://github.com/intellectronica/ruler)(`.ruler/`)로 CLAUDE.md, AGENTS.md 같은 에이전트 파일을 만드는 팀을 위한 도구입니다.

## 주요 기능

- 무엇이 같고 다르고 없는지 웹 폼에서 먼저 보고, 프로젝트마다 지침을 고릅니다.
- 프로젝트에서 고친 내용과 바꿈을 잃지 않고 `guideline update` 로 모든 프로젝트를 최신으로 맞춥니다.
- 새로 클론하거나 새 워크트리를 만들면 커밋한 `.guideline/` 사본에서 `guideline apply` 로 서버 없이 준비합니다.
- 프로젝트에서 고친 내용을 제안으로 올리고, 관리자는 차이와 3-way merge 결과를 보고 검토합니다.
- 여러 서버의 지침을 한 프로젝트에 함께 받고, 겹치는 이름은 별칭으로 나눕니다.
- `guideline pick --local` 로 프로젝트가 커밋하는 것은 그대로 두고 나에게만 블록을 더하거나 뺍니다. `--role` 을 붙이면 워크트리마다 따로 둡니다.
- 서버의 `/llms.txt` 와 `guideline-sync` 스킬을 따르는 에이전트에게 맡깁니다.

## 설치

요구 사항: Node 24 이상, ruler 를 쓰는 프로젝트.

```bash
npm install -g guideline-manage
```

설치를 확인하세요.

```bash
guideline help
```

출력의 첫 줄은 다음과 같습니다.

```text
사용법: guideline <명령> [옵션]
```

지침 서버는 이 저장소에서 Docker Compose 로 띄웁니다. [지침 서버 배포하기](docs/manual/ko/how-to/deploy-a-server.md)를 보세요.

## 빠른 시작

1. 머신마다 한 번 지침 서버에 로그인하세요. 브라우저가 열리면 화면의 코드가 터미널과 같은지 확인하고 **승인**을 누르세요.

   ```bash
   guideline login --server <YOUR_SERVER_URL>
   ```

   ```text
   로그인: <YOUR_SERVER_URL>/cli/login?callback=…
   로그인했습니다: <YOUR_SERVER_URL> (cli-<호스트>-…)
   토큰 범위: read
   ```

2. ruler 프로젝트의 루트에서 폼을 열고, 지침을 고르고, 제출하세요.

   ```bash
   guideline pick --server <YOUR_SERVER_URL>
   ```

   CLI 가 `guideline.json` 에 서버 주소를 남기므로 두 번째부터는 `--server` 를 빼도 됩니다.

3. 터미널에 쓴 것과 남은 할 일이 나옵니다. 예를 들어 파일 세 개짜리 `base` 스택을 고르면 다음과 같습니다.

   ```text
   반영했습니다(r2). 쓴 파일 11개, 삭제한 파일 0개
     쓰기  .guideline/rules/base/00-agent.md
     쓰기  .guideline/rules/base/01-git.md
     쓰기  .guideline/rules/base/02-docs.md
     쓰기  .ruler/ruler.project.toml
     쓰기  .gitignore
     쓰기  .ruler/base/00-agent.md
     쓰기  .ruler/base/01-git.md
     쓰기  .ruler/base/99-reference.md
     쓰기  .ruler/guideline.md
     쓰기  docs/guideline/README.md
     쓰기  docs/guideline/base/02-docs.md
   ```

   `.guideline/`, `.ruler/ruler.project.toml`, `.gitignore`, `guideline.json`, `guideline-lock.json` 을 커밋하세요.
   `.ruler/<스택>/`, `.ruler/guideline.md`, `docs/guideline/` 아래 파일은 생성물이라 `.gitignore` 에 적힙니다. 새로 클론했거나 새 워크트리에서는 `guideline apply` 로 만드세요.

아직 서버가 없다면 [시작하기](docs/manual/ko/getting-started.md)에서 내 컴퓨터에 먼저 띄웁니다.

## 설정

CLI 와 서버는 환경 변수를 읽습니다. 가장 많이 바꾸는 것은 언어입니다.

| 항목 | 기본값 | 설명 |
| --- | --- | --- |
| `GUIDELINE_LANG` | `en` | CLI 메시지, 관리자 웹, 프로젝트에 쓰는 글의 언어. 한국어는 `ko`. CLI 와 서버에 각각 둡니다 |

모든 설정은 [설정](docs/manual/ko/configuration.md)에 있습니다. 다른 언어는 [언어팩 더하기](docs/manual/ko/how-to/add-a-language-pack.md)를 보세요.

## 문서

- [시작하기](docs/manual/ko/getting-started.md)
- [따라 하기 목록](docs/manual/README.md)
- [설정](docs/manual/ko/configuration.md)
- [레퍼런스](docs/manual/ko/reference.md)
- [문제 해결](docs/manual/ko/troubleshooting.md)
- [변경 기록](CHANGELOG.md)(영어)

## 기여하기

이슈와 풀 리퀘스트를 환영합니다. 개발 방법, 저장소 구조, 릴리스는 [CONTRIBUTING.md](CONTRIBUTING.md)(영어)를 보세요.

## 라이선스

MIT License. 자세한 내용은 [LICENSE](LICENSE) 를 보세요.
