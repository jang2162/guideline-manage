<!-- source: docs/manual/en/how-to/back-up-and-restore.md @ v0.35.0 -->
[English](../../en/how-to/back-up-and-restore.md) | **한국어**

# 서버 백업과 복구

서버의 자동 백업과 백업으로 복구하는 방법입니다.
지침 서버를 운영하는 사람을 위한 문서입니다.

## 자동 백업

- 서버는 시작할 때와 그 뒤 24시간마다 데이터 폴더에 `backups/guideline-<YYYYMMDD-HHmmss>.db`(UTC)를 만듭니다. 빈 서버는 백업하지 않습니다.
- `GUIDELINE_BACKUP_KEEP`(기본 14)개를 넘는 자동 백업은 지웁니다.
- 자동으로 지우지 않는 백업이 둘 있습니다. `guideline-before-postgres-….db`는 0.34 이하의 데이터를 PostgreSQL로 옮기기 전에, `guideline-before-restore-<시각>.db`는 복원하기 전에 만듭니다.
- 파일 하나에 모든 지침과 이력, 제안, 발급한 토큰(해시)이 들어 있습니다. 웹 로그인과 `.env`는 들어 있지 않습니다.
- 고르기 폼은 백업에 넣지 않습니다. 길어야 하루 남는 것입니다.

## 지침 내려받기

- 블록 상세의 **블록 다운로드(.tar.gz)** 는 그 블록을 원본 구조로 줍니다.
- `GET /api/v1/orgs/default/archive` 는 원본 전체를 줍니다. CLI 가 쓰는 것입니다.

## 지금 백업하기

```bash
docker compose exec server node server/bin/guideline-server.js backup --out /data/backups/<name>.db
```

PostgreSQL의 도구로 DB 전체를 백업하려면 `docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U postgres -Fc guideline' > guideline.dump`를 실행하세요.

## 백업으로 복구하기

1. 서버를 멈추세요. PostgreSQL은 그대로 둡니다.

   ```bash
   docker compose stop server
   ```

2. 파일을 복원하세요. 지금 데이터를 먼저 백업합니다. 복원이 실패하면 지금 데이터가 그대로 남습니다.

   ```bash
   docker compose run --rm migrate restore /data/backups/<backup>.db
   ```

3. 서버를 띄우세요.

   ```bash
   docker compose start server
   ```

## 다음 문서

- [서버와 CLI 업데이트](upgrade.md)
- [서버 환경 변수](../configuration.md#서버-환경-변수)
