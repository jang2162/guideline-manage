import { sql } from 'kysely'
import type { Kysely } from 'kysely'
import type { Migration } from 'kysely/migration'

/**
 * 첫 스키마. 배포한 뒤에는 고치지 않고 새 파일을 더한다.
 *
 * - 번호(리비전, 제안, 토큰)는 조직마다 1부터다. 리비전 번호는 프로젝트의 guideline-lock.json 에 적혀 있어 UUID 로 바꾸지 않는다.
 *   순번(sequence)도 쓰지 않는다. 순번은 조직이 나눠 쓰고, 되돌린 트랜잭션이 번호를 건너뛴다.
 * - 글자 열은 `COLLATE "C"`(바이트 순서)다. 0.34 까지의 SQLite 와 목록의 순서가 같아야 한다.
 * - 외래 키에는 언제나 조직을 넣는다. 외래 키 검사는 RLS 를 거치지 않아 정책만으로는 남의 행을 가리킬 수 있다.
 */
const TABLES = `
CREATE TABLE public.tokens (
  org_id uuid NOT NULL,
  id integer NOT NULL,
  name text COLLATE "C" NOT NULL,
  hash text COLLATE "C" NOT NULL,
  scope text COLLATE "C" NOT NULL CHECK (scope IN ('read', 'propose', 'admin')),
  created_at timestamptz(3) NOT NULL,
  last_used_at timestamptz(3),
  revoked_at timestamptz(3),
  deleted_at timestamptz(3),
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, hash)
);
CREATE UNIQUE INDEX tokens_live_name ON public.tokens (org_id, name) WHERE deleted_at IS NULL;

CREATE TABLE public.revisions (
  org_id uuid NOT NULL,
  id integer NOT NULL,
  created_at timestamptz(3) NOT NULL,
  author text COLLATE "C" NOT NULL,
  token_id integer,
  message text COLLATE "C" NOT NULL,
  source text COLLATE "C" NOT NULL CHECK (source IN ('import', 'web', 'revert', 'proposal', 'seed')),
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, token_id) REFERENCES public.tokens (org_id, id)
);

-- content 와 hash 가 모두 NULL 이면 그 리비전에서 지운 것이다.
CREATE TABLE public.file_versions (
  org_id uuid NOT NULL,
  path text COLLATE "C" NOT NULL,
  revision_id integer NOT NULL,
  content bytea,
  hash text COLLATE "C",
  PRIMARY KEY (org_id, path, revision_id),
  FOREIGN KEY (org_id, revision_id) REFERENCES public.revisions (org_id, id),
  CHECK ((content IS NULL) = (hash IS NULL))
);
CREATE INDEX file_versions_revision ON public.file_versions (org_id, revision_id);
CREATE INDEX file_versions_hash ON public.file_versions (org_id, hash);

CREATE TABLE public.head (
  org_id uuid NOT NULL,
  path text COLLATE "C" NOT NULL,
  revision_id integer NOT NULL,
  hash text COLLATE "C" NOT NULL,
  PRIMARY KEY (org_id, path),
  FOREIGN KEY (org_id, path, revision_id) REFERENCES public.file_versions (org_id, path, revision_id)
);

-- token_id 0 은 환경 변수의 관리자 토큰이다. 그래서 외래 키를 걸지 않는다. payload 와 selection 은 글자 그대로 돌려줘야 해 jsonb 가 아니다.
CREATE TABLE public.forms (
  org_id uuid NOT NULL,
  id text COLLATE "C" NOT NULL,
  link_hash text COLLATE "C" NOT NULL,
  token_id integer,
  revision integer NOT NULL,
  payload text COLLATE "C" NOT NULL,
  status text COLLATE "C" NOT NULL CHECK (status IN ('pending', 'submitted', 'cancelled', 'expired')),
  selection text COLLATE "C",
  created_at timestamptz(3) NOT NULL,
  opened_at timestamptz(3),
  ping_at timestamptz(3),
  finished_at timestamptz(3),
  PRIMARY KEY (org_id, id)
);

CREATE TABLE public.proposals (
  org_id uuid NOT NULL,
  id integer NOT NULL,
  title text COLLATE "C" NOT NULL,
  description text COLLATE "C" NOT NULL,
  project text COLLATE "C",
  token_id integer,
  author text COLLATE "C" NOT NULL,
  status text COLLATE "C" NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at timestamptz(3) NOT NULL,
  decided_at timestamptz(3),
  note text COLLATE "C",
  revision_id integer,
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, token_id) REFERENCES public.tokens (org_id, id),
  FOREIGN KEY (org_id, revision_id) REFERENCES public.revisions (org_id, id)
);

CREATE TABLE public.proposal_changes (
  org_id uuid NOT NULL,
  proposal_id integer NOT NULL,
  path text COLLATE "C" NOT NULL,
  content bytea,
  base_hash text COLLATE "C",
  PRIMARY KEY (org_id, proposal_id, path),
  FOREIGN KEY (org_id, proposal_id) REFERENCES public.proposals (org_id, id)
);

-- 아래 둘은 조직의 것이 아니다. 로그아웃한 관리자 세션과, SQLite 에서 옮긴 기록이다.
CREATE TABLE public.ended_sessions (
  id_hash text COLLATE "C" PRIMARY KEY,
  expires_at timestamptz(3) NOT NULL
);

-- 많아야 한 줄이다. files 는 옮긴 파일 바이트의 해시, digest 는 내용의 해시, tables 는 테이블마다의 줄 수와 해시다.
CREATE TABLE public.sqlite_import (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  files text COLLATE "C" NOT NULL,
  digest text COLLATE "C" NOT NULL,
  tables jsonb NOT NULL,
  imported_at timestamptz(3) NOT NULL
);
`

/** 조직의 데이터를 담는 테이블. 부모가 먼저다. */
export const TENANT_TABLES = ['tokens', 'revisions', 'file_versions', 'head', 'forms', 'proposals', 'proposal_changes']

export const init: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql.raw(TABLES).execute(db)
    for (const table of TENANT_TABLES) await sql`SELECT core.enable_tenant_rls(${`public.${table}`}::regclass)`.execute(db)
    // 옮기기와 복원은 조직의 데이터와 그 기록을 한 트랜잭션(withSystem)에 담는다. single 모드에는 역할이 없다.
    await sql`
      DO $$
      BEGIN
        IF (SELECT mode FROM core.db_mode) = 'roles' THEN
          GRANT SELECT, INSERT, DELETE ON public.sqlite_import TO app_system;
        END IF;
      END
      $$`.execute(db)
  },
}
