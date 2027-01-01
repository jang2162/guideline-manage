// 시험이 쓰는 로그인의 값. 본 DB 를 만드는 쪽(pg-setup.js)과 시험(helpers.js)이 같은 것을 써야 세션이 통한다.

/** 0.35 까지의 관리자 토큰. 본 DB 에 아직 통하는 것으로 들어 있다. */
export const ADMIN = 'admin-token-'.padEnd(40, 'x');
export const PASSWORD = 'correct horse battery staple';
export const AUTH_SECRET = 'test-secret-'.padEnd(40, 'x');
export const ENCRYPTION_KEYS = `k1:${Buffer.alloc(32, 7).toString('base64')}`;
export const LOGIN_CONFIG = {
  auth: { PUBLIC_URL: 'http://guideline.test', DEPLOYMENT_MODE: 'selfhost', AUTH_SECRET, TRUST_PROXY: undefined },
  encryptionKeys: ENCRYPTION_KEYS,
};
