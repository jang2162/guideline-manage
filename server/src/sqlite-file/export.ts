import { existsSync, renameSync, rmSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { openDb } from './schema.js'
import { lockOrg } from '../pg/tenant.ts'
import type { OrgTx } from '../pg/tenant.ts'
import { SqliteFile, SqliteFileError } from './source.ts'
import { Digester, TABLES } from './tables.ts'
import type { TableDigest } from './tables.ts'
import { orgRows } from './transfer.ts'

const toSqlite = (v: unknown): string | number | null | Uint8Array => (v instanceof Date ? v.toISOString() : (v as string | number | null | Uint8Array))

/**
 * 조직의 데이터를 guideline.db 모양의 파일로 낸다. 0.34 의 서버가 그대로 열 수 있다. 폼은 하루면 없어지는 것이라 뺀다.
 * 다 쓴 뒤 다시 읽어 견주고 이름을 바꾼다. 도중에 꺼져도 반쪽 파일이 그 이름으로 남지 않는다.
 */
export async function exportFile(tx: OrgTx, file: string): Promise<TableDigest[]> {
  if (existsSync(file)) throw new SqliteFileError(`${file} already exists`)
  // 테이블을 차례로 읽는 사이에 저장이 끼면 앞뒤가 맞지 않는다.
  await lockOrg(tx)
  const part = `${file}.part`
  rmSync(part, { force: true })
  let db: DatabaseSync | null = null
  try {
    db = openDb(part) as DatabaseSync
    // 파일 하나로 끝나게 한다.
    db.exec('PRAGMA journal_mode = DELETE; BEGIN')
    const written: TableDigest[] = []
    for (const spec of TABLES) {
      const digester = new Digester(spec)
      if (spec.name !== 'forms') {
        const columns = Object.keys(spec.columns)
        const insert = db.prepare(`INSERT INTO ${spec.name} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
        for await (const row of orgRows(tx.trx, tx.orgId, spec)) {
          digester.add(row)
          insert.run(...columns.map((c) => toSqlite(row[c])))
        }
      }
      written.push(digester.result())
    }
    db.exec('COMMIT')
    db.close()
    db = null
    const copy = await SqliteFile.open(part)
    try {
      const { problems, digests } = copy.check()
      const different = digests.filter((d, i) => d.sha256 !== written[i]!.sha256).map((d) => d.table)
      if (problems.length + different.length > 0) throw new SqliteFileError(`the written file is wrong: ${[...problems, ...different].join('; ')}`)
    } finally {
      copy.close()
    }
    renameSync(part, file)
    return written
  } catch (e) {
    db?.close()
    rmSync(part, { force: true })
    throw e
  }
}
