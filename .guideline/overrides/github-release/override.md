# github-release — 이 프로젝트의 바꿈

## 매 릴리스는 버전 커밋을 main 에 직접 push 하고, CI 와 시험 실행이 통과한 뒤 태그 하나를 push 한다

바꾸는 절: `github-release/00-release-flow.md` 「매 릴리스는 버전 커밋 → main 병합 → CI 통과 확인 → 태그 하나 push 순서로 한다」

명령은 `CONTRIBUTING.md` 「Releases」 가 갖는다. 순서는 이렇다.

1. 버전 원천(`package.json`)을 올린다. 같은 커밋에 `CHANGELOG.md` 의 `Unreleased` → 새 버전 절, 번역본의 `source` 줄, 버전을 글자로 품은 다른 파일을 함께 올린다. `git grep -n '<옛 버전>'` 으로 찾는다.
2. 태그 전에 로컬에서 `pnpm test` 를 돌린다.
3. PR 없이 main 에 커밋하고 태그 없이 push 한다.
4. main 의 그 커밋에서 CI 가 초록인지 본다.
5. 그 커밋에서 릴리스 워크플로를 손으로 한 번 돌려(`gh workflow run release.yml --ref main`) `pack` 과 `dry-run` 잡이 통과하는지 본다. 실패하면 태그를 만들지 않고 main 을 고친 뒤 3 부터 다시 한다.
6. 태그를 그 커밋에 달고 **그 태그 하나만** 민다.
7. 실행을 끝까지 지켜보고 원본의 「결과는 공개된 쪽에서 확인한다」 절대로 본다.

- **Why:** PR 을 거치지 않으면 `package.json` 을 바꾼 PR 에서 저절로 도는 dry-run 이 빠진다. 손으로 돌린 실행은 `push` 이벤트가 아니어서 게시하지 않고, 태그 전에 같은 팩·게시 경로를 확인해 준다. 버전을 품은 파일을 빠뜨리면 릴리스가 죽어 태그를 지우고 다시 밀어야 한다. `git push --tags` 처럼 한 번에 태그를 셋 넘게 밀면 GitHub 이 태그 이벤트를 만들지 않아 아무 일도 일어나지 않고 실패 기록도 남지 않는다.
- **How to apply:** `git push --follow-tags` 는 새 태그가 하나일 때만 쓴다. 원격이 여럿이면 GitHub 원격 이름을 명시한다. 태그 형식 검사와 「태그 커밋이 main 위인가」 검사는 태그 push 에서만 돌아 시험 실행이 보지 못한다.
