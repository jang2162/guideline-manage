import { createAuth } from '@sillplate/auth'
import type { Auth } from '@sillplate/auth'
import { z } from 'zod'
import type { Config } from '../config.ts'
import type { Pg } from '../pg/client.ts'
import * as previousAdminToken from './previous-admin-token.ts'
import { answerPublicRead } from './public-read.ts'

/** 첫 설정에서 이 서버가 더 묻는 것. 답하지 않으면 닫힌 쪽이다. */
const options = z.object({ publicRead: z.boolean().default(false) })

export type LoginOptions = {
  config: Pick<Config, 'auth' | 'encryptionKeys'>
  pg: Pg
  /** 계정이 생기기 전부터 쓰던 서버인가(instance.ts) */
  adopted: boolean
  /** 서버의 언어. 한국어가 아니면 영어로 말한다. */
  lang: string
  /** 로그인과 계정의 일을 적는 곳. 비밀값과 로그인 칸에 친 글자는 오지 않는다. */
  log?: (line: string) => void
  onWarning?: (line: string) => void
}

/** 사람의 로그인, 첫 설정, 계정 복구. 서버와 명령(`setup`, `admin`)이 같은 것을 쓴다. 토큰은 `app.js` 가 먼저 본다. */
export function createLogin({ config, pg, adopted, lang, log = () => {}, onWarning = () => {} }: LoginOptions): Auth {
  return createAuth({
    pool: pg.pool,
    config: config.auth,
    // 이름을 바꾸면 쿠키의 이름이 바뀌어 모두 다시 로그인한다.
    service: { name: 'guideline', command: 'docker compose exec server guideline-server' },
    language: lang === 'ko' ? 'ko' : 'en',
    setup: {
      options,
      async save(client, { orgId, options: answer }) {
        // 쓰던 서버에서 계정만 만드는 것이다. 공개 상태는 그대로 둔다.
        if (!adopted) await answerPublicRead(client, orgId, answer.publicRead)
      },
      // 쓴 것으로 적지 않는다. 적으면 아직 이 토큰을 쓰는 CLI 가 있는 것처럼 보인다.
      verifyPreviousToken: async (token) => (await previousAdminToken.verify(pg.db, token, { use: false })) === 'ok',
    },
    secondFactor: { encryptionKeys: config.encryptionKeys },
    onEvent: ({ action, outcome, user, address }) => log(`${action} ${outcome} (account ${user?.username ?? 'unknown'}, address ${address ?? 'unknown'})`),
    onWarning,
  })
}
