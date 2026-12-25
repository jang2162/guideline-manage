import { pathsTree } from '../../cli/src/tree.js'

export type SnapshotFile = { path: string; hash: string; content: Buffer }

/** 리비전 하나의 파일과 내용 전부. 리비전은 바뀌지 않으므로 한 번 읽어 두면 목록 해석과 화면은 DB 없이 바로 읽는다. */
export class Snapshot {
  readonly rev: number
  /** 경로 → 해시. 경로순. */
  readonly hashes: ReadonlyMap<string, string>
  /** 목록 해석 코드(cli/src/catalog.js)에 넘기는 트리. */
  readonly tree: ReturnType<typeof pathsTree>
  readonly bytes: number
  readonly #files: ReadonlyMap<string, SnapshotFile>

  constructor(rev: number, files: SnapshotFile[]) {
    this.rev = rev
    this.#files = new Map(files.map((f) => [f.path, f]))
    this.hashes = new Map(files.map((f) => [f.path, f.hash]))
    this.tree = pathsTree([...this.hashes.keys()], (p) => this.read(p))
    // 경로와 해시, 객체가 차지하는 몫을 어림해 더한다.
    this.bytes = files.reduce((sum, f) => sum + f.content.length + f.path.length + 300, 0)
  }

  /** 파일의 내용. 없으면 null. */
  read(path: string): Buffer | null {
    return this.#files.get(path)?.content ?? null
  }

  /** 파일의 해시. 없으면 null. */
  hash(path: string): string | null {
    return this.#files.get(path)?.hash ?? null
  }

  /** 파일의 목록. 경로순. */
  list(): { path: string; hash: string; size: number }[] {
    return [...this.#files.values()].map(({ path, hash, content }) => ({ path, hash, size: content.length }))
  }
}

/**
 * 스냅숏을 조직과 리비전으로 기억한다. **열쇠에 조직이 있어야 한다.** 리비전 번호는 조직마다 1부터라, 번호만으로 찾으면 다른 조직의 원본이 나온다.
 * 크기의 합이 maxBytes 를 넘으면 오래 쓰지 않은 것부터 버린다.
 */
export class SnapshotCache {
  readonly #all = new Map<string, Snapshot>()
  readonly #maxBytes: number
  #bytes = 0

  constructor(maxBytes = 64 * 1024 * 1024) {
    this.#maxBytes = maxBytes
  }

  get(orgId: string, rev: number): Snapshot | undefined {
    const key = `${orgId}:${rev}`
    const hit = this.#all.get(key)
    if (hit) {
      this.#all.delete(key)
      this.#all.set(key, hit)
    }
    return hit
  }

  set(orgId: string, snapshot: Snapshot): void {
    const key = `${orgId}:${snapshot.rev}`
    if (snapshot.bytes > this.#maxBytes || this.#all.has(key)) return
    this.#all.set(key, snapshot)
    this.#bytes += snapshot.bytes
    for (const [k, s] of this.#all) {
      if (this.#bytes <= this.#maxBytes) break
      this.#all.delete(k)
      this.#bytes -= s.bytes
    }
  }

  get bytes(): number {
    return this.#bytes
  }
}
