# base — 이 프로젝트의 바꿈

## `docs/superpowers/` 는 커밋하지 않고 로컬에만 둔다

바꾸는 절: `base/11-docs-layout.md` 「`docs/` 바로 아래에는 문서를 만들지 않고, 수명으로 갈래를 골라 그 안에 만든다」

설계·계획·판단 기록(`docs/superpowers/` 의 `specs/`·`plans/`·`reports/`)은 원본의 자리에 쓰되 커밋하지 않는다. 다른 갈래는 원본을 그대로 따른다.

- **Why:** 이 저장소는 설계 이력을 공개하지 않는다. `.gitignore` 가 `/docs/superpowers/` 를 가린다.
- **How to apply:** `git add -f` 로 넣지 않는다. 새 워크트리에는 따라오지 않으므로 워커 브리프에는 절대 경로로 가리킨다.
