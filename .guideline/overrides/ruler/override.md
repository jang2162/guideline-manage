# ruler — 이 프로젝트의 바꿈

## ruler 만 devDependency 로 두고, guideline 은 체크아웃의 CLI 로 부른다

바꾸는 절: `ruler/03-install.md` 「`guideline-manage` 와 ruler 는 devDependency 로 고정하고 설치본으로 부른다」

이 저장소가 `guideline-manage` 패키지 자신이다. `package.json` 에 `guideline-manage` 의존과 `prepare` 를 두지 않고, 지침 생성물은 `node cli/bin/guideline.js apply` 로 만든다. `@intellectronica/ruler` 는 devDependency 로 고정한다.

- **Why:** 자기 자신을 의존으로 넣으면 지금 고치는 CLI 가 아니라 레지스트리의 옛 CLI 가 생성물을 만든다.
- **How to apply:** 새로 클론한 뒤와 `.ruler/`·`.guideline/` 을 고친 뒤에 직접 돌린다. Orca 워크트리에서는 `orca.yaml` 의 `scripts.setup` 이 돌린다. `docs/guideline/ruler/SETUP.md` 「확인」 의 `prepare` 항목은 이 저장소에 적용하지 않는다.
