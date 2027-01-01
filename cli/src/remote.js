import { packageVersion } from './paths.js';
import { archiveTree } from './tar-read.js';
import { t } from './i18n.js';

export class ServerError extends Error {
  /**
   * @param {string} message 사용자에게 보일 이유(서버가 준 error 가 있으면 그것)
   * @param {number} [status] HTTP 상태. 서버에 닿지 못했으면 0
   * @param {any} [body] 응답 JSON
   */
  constructor(message, status = 0, body = null) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** 이 CLI 가 필요로 하는 서버 API 수준. */
export const API_LEVEL = 2;

/** 서버 주소: --server > 매니페스트 > GUIDELINE_SERVER. 끝의 / 는 뗀다. */
export function serverOf({ flag, manifest, env = process.env }) {
  const s = flag || manifest?.server || env.GUIDELINE_SERVER || null;
  return s ? s.replace(/\/+$/, '') : null;
}

/** 서버의 조직. 지금 서버는 조직 하나만 갖는다. */
const ORG = 'default';

/**
 * 지침 서버의 /api/v1 클라이언트. 조직의 데이터는 서버가 조직 주소를 알면(health 의 orgPaths, 0.34 부터) 그 주소로, 아니면 옛 주소로 부른다.
 * @param {{ server: string, token?: string | null, fetchImpl?: typeof fetch, version?: string }} opts
 */
export function remoteClient({ server, token = null, fetchImpl = fetch, version = packageVersion() }) {
  const base = `${server.replace(/\/+$/, '')}/`;
  async function call(method, apiPath, { body, raw = false, auth = true, extra = {} } = {}) {
    const headers = { 'X-Guideline-Client': version, ...extra };
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetchImpl(new URL(`api/v1/${apiPath}`, base), {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ServerError(t('remote.unreachable', { server, reason: e.cause?.code ?? e.message }));
    }
    if (raw && res.ok) return Buffer.from(await res.arrayBuffer());
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) throw new ServerError(data?.userMessage ?? data?.error ?? t('remote.status', { status: res.status }), res.status, data);
    return data;
  }
  /** @type {boolean | undefined} 아직 묻지 않았으면 undefined */
  let orgPaths;
  async function health() {
    const h = await call('GET', 'health', { auth: false });
    orgPaths = h?.orgPaths === true;
    return h;
  }
  /** health 가 오류로 답하면 옛 주소로 부른다. 그 답이 명령에 맞는 오류를 말한다. */
  async function knowsOrgPaths() {
    if (orgPaths === undefined) {
      await health().catch(e => {
        if (!e.status) throw e;
        orgPaths = false;
      });
    }
    return orgPaths;
  }
  async function orgCall(method, apiPath, opts) {
    return call(method, await knowsOrgPaths() ? `orgs/${ORG}/${apiPath}` : apiPath, opts);
  }
  /** 조직 주소는 제안을 나눠 준다. 끝까지 받아 옛 주소와 같은 모양으로 낸다. */
  async function proposals(status) {
    const query = new URLSearchParams(status ? { status } : {});
    if (!await knowsOrgPaths()) return call('GET', query.size ? `proposals?${query}` : 'proposals');
    const all = [];
    query.set('limit', '200');
    for (;;) {
      const page = await orgCall('GET', `proposals?${query}`);
      all.push(...page.data);
      if (!page.nextCursor) return { proposals: all };
      query.set('cursor', page.nextCursor);
    }
  }
  return {
    server,
    health,
    tree: rev => orgCall('GET', rev ? `tree?rev=${rev}` : 'tree'),
    archive: rev => orgCall('GET', `archive?rev=${rev}`, { raw: true }),
    createForm: body => orgCall('POST', 'forms', { body }),
    // 토큰 없이 만든 폼은 링크 토큰(폼 주소의 k)이 결과를 볼 권한이다.
    formResult: (id, wait, link = null) => orgCall('GET', `forms/${encodeURIComponent(id)}/result?wait=${wait}`, { extra: link ? { 'X-Form-Link': link } : {} }),
    // 폼 웹 화면의 취소(/forms/:id/cancel). createForm 이 준 폼 주소의 링크 토큰(k)이 쿠키 권한이고, Origin 은 그 주소의 것(서버의 공개 주소)이어야 한다.
    // 이미 닫힌 폼(409)은 취소된 것과 같다.
    cancelForm: async formUrl => {
      const form = new URL(formUrl);
      const url = new URL(`forms${form.pathname.replace(/^.*\/forms/, '')}/cancel`, base);
      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST', body: '{}',
          headers: {
            'Content-Type': 'application/json', Origin: form.origin, Cookie: `gf=${encodeURIComponent(form.searchParams.get('k') ?? '')}`, 'X-Guideline-Client': version,
          },
        });
      } catch (e) {
        throw new ServerError(t('remote.unreachable', { server, reason: e.cause?.code ?? e.message }));
      }
      if (!res.ok && res.status !== 409) throw new ServerError(t('remote.status', { status: res.status }), res.status);
    },
    // 승인을 기다리는 로그인을 만든다. 답의 code 는 승인 화면에도 똑같이 보인다. 이 주소를 모르는 0.35 까지의 서버(404)면 null.
    openLogin: request => call('POST', 'cli/logins', { body: request, auth: false }).catch(e => {
      if (e instanceof ServerError && e.status === 404) return null;
      throw e;
    }),
    exchange: (code, verifier) => call('POST', 'cli/token', { body: { code, verifier }, auth: false }),
    revokeSelf: () => call('DELETE', 'tokens/self'),
    createProposal: body => orgCall('POST', 'proposals', { body }),
    proposals,
    // ?diff=1 을 모르는 옛 서버는 change 에 diff 를 넣지 않는다.
    proposal: id => orgCall('GET', `proposals/${id}?diff=1`),
    // 보낸 토큰의 { kind, name, scope }. whoami 가 없는 옛 서버(404)면 null.
    whoami: () => call('GET', 'whoami').catch(e => {
      if (e instanceof ServerError && e.status === 404) return null;
      throw e;
    }),
  };
}

/**
 * 토큰의 { name, scope }. 토큰이 없거나 틀렸거나, 서버가 옛것이거나 닿지 않으면 null — 이것 때문에 명령이 실패하지는 않는다.
 * @returns {Promise<{ name: string | null, scope: string } | null>}
 */
export async function tokenInfo(client) {
  try {
    const w = await client.whoami();
    return w && typeof w.scope === 'string' ? { name: w.name ?? null, scope: w.scope } : null;
  } catch {
    return null;
  }
}

/** 사용자에게 보일 오류 문장. */
export function explain(e, server) {
  if (!(e instanceof ServerError)) return e.message;
  if (e.status === 401) return t('common.loginNeeded', { url: server });
  if (e.status === 426) return t('remote.cliOld', { reason: e.message });
  return e.message;
}

/** 서버 수준을 확인하고 최신 리비전의 원본 트리를 받는다. */
export async function loadSource(client) {
  const h = await client.health();
  if (!(h.api >= API_LEVEL)) throw new ServerError(t('remote.serverOld', { api: h.api ?? 1 }));
  if (!(h.revision >= 1)) throw new ServerError(t('remote.empty'));
  return { revision: h.revision, tree: archiveTree(await client.archive(h.revision)) };
}

/** 리비전 rev 의 원본 트리. 제안의 기준이다. */
export async function loadRevision(client, rev) {
  return archiveTree(await client.archive(rev));
}
