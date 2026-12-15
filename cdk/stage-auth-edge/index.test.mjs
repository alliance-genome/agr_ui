import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  AUTHORIZE_URL,
  CALLBACK_PATH,
  ID_COOKIE,
  ISSUER,
  JWKS_URL,
  LOGOUT_PATH,
  LOGOUT_URL,
  OAUTH_COOKIE,
  OAUTH_MAX_AGE_SEC,
  ORIGIN_VERIFY_HEADER,
  REFRESH_COOKIE,
  REFRESH_MAX_AGE_SEC,
  SSM_PARAMS,
  TEST_BYPASS_HEADER,
  TOKEN_URL,
  createEdgeAuthHandler,
} from './index.mjs';

const TEST_CLIENT_ID = 'stage-test-client-id';
const TEST_ORIGIN_VERIFY = 'stage-origin-verify-placeholder';
const TEST_BYPASS_VALUE = 'agr-release-test-header-placeholder';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const { publicKey: publicKey2, privateKey: privateKey2 } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const testJwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'test-kid-1',
  alg: 'RS256',
  use: 'sig',
};
const testJwk2 = {
  ...publicKey2.export({ format: 'jwk' }),
  kid: 'test-kid-2',
  alg: 'RS256',
  use: 'sig',
};

function b64url(input) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function signJwt(payload, headerOverrides = {}, key = privateKey) {
  const header = { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT', ...headerOverrides };
  const encodedHeader = b64url(JSON.stringify(header));
  const encodedPayload = b64url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${encodedHeader}.${encodedPayload}`);
  signer.end();
  const sig = b64url(signer.sign(key));
  return `${encodedHeader}.${encodedPayload}.${sig}`;
}

function makeEvent({ uri = '/', querystring = '', method = 'GET', headers = {} } = {}) {
  return {
    Records: [
      {
        cf: {
          request: {
            uri,
            querystring,
            method,
            headers,
          },
        },
      },
    ],
  };
}

function makeMockFetch({ tokenResponse = null, tokenStatus = 200, jwksKeys = null } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (url === JWKS_URL) {
      const keys = typeof jwksKeys === 'function' ? jwksKeys(calls) : (jwksKeys ?? [testJwk]);
      return {
        ok: true,
        status: 200,
        json: async () => ({ keys }),
      };
    }
    if (url === TOKEN_URL) {
      return {
        ok: tokenStatus >= 200 && tokenStatus < 300,
        status: tokenStatus,
        json: async () => tokenResponse,
      };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  fn.calls = calls;
  return fn;
}

function makeHandler(opts = {}) {
  let currentNowMs = (opts.nowSec ?? 1_800_000_000) * 1000;
  const mockFetch = opts.fetch ?? makeMockFetch(opts);
  const handler = createEdgeAuthHandler({
    fetch: mockFetch,
    nowMs: () => currentNowMs,
    fetchSsmParameters: opts.fetchSsmParameters,
    getConfig: opts.useSsm
      ? undefined
      : (opts.getConfig ??
        (async () => ({
          clientId: TEST_CLIENT_ID,
          originVerifySecret: TEST_ORIGIN_VERIFY,
          testBypassToken: TEST_BYPASS_VALUE,
        }))),
  });
  return {
    handler,
    mockFetch,
    nowSec: opts.nowSec ?? 1_800_000_000,
    advanceMs: (ms) => {
      currentNowMs += ms;
    },
  };
}

test('GET and HEAD /robots.txt return Disallow all without requiring login', async () => {
  const { handler } = makeHandler();
  const getRes = await handler(makeEvent({ uri: '/robots.txt', method: 'GET' }));
  assert.equal(getRes.status, '200');
  assert.match(getRes.body, /Disallow: \//);

  const headRes = await handler(makeEvent({ uri: '/robots.txt', method: 'HEAD' }));
  assert.equal(headRes.status, '200');
  assert.equal(headRes.body, '');
});

test('Unauthenticated document GET redirects to Cognito with PKCE and strips spoofed origin header', async () => {
  const { handler } = makeHandler();
  const res = await handler(
    makeEvent({
      uri: '/gene/HGNC:1100',
      querystring: 'tab=summary',
      headers: {
        [ORIGIN_VERIFY_HEADER]: [{ key: 'X-Stage-Origin-Verify', value: 'spoofed' }],
      },
    })
  );
  assert.equal(res.status, '302');
  const loc = res.headers.location[0].value;
  assert.ok(loc.startsWith(`${AUTHORIZE_URL}?`));
  const parsed = new URL(loc);
  assert.equal(parsed.searchParams.get('client_id'), TEST_CLIENT_ID);
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('response_type'), 'code');
  const setCookie = res.headers['set-cookie'][0].value;
  assert.ok(setCookie.startsWith(`${OAUTH_COOKIE}=`));
  assert.match(setCookie, new RegExp(`HttpOnly; Secure; SameSite=Lax; Max-Age=${OAUTH_MAX_AGE_SEC}`));
});

test('Unauthenticated /api/* request returns 401 JSON instead of redirect', async () => {
  const { handler } = makeHandler();
  const res = await handler(makeEvent({ uri: '/api/releaseInfo' }));
  assert.equal(res.status, '401');
  assert.equal(JSON.parse(res.body).error, 'authentication_required');
});

test('Unauthenticated non-document subresource request returns 401 JSON', async () => {
  const { handler } = makeHandler();
  const res = await handler(
    makeEvent({
      uri: '/assets/app.js',
      headers: { 'sec-fetch-dest': [{ key: 'Sec-Fetch-Dest', value: 'script' }] },
    })
  );
  assert.equal(res.status, '401');
});

test('Valid x-agr-test-token bypasses Cognito, strips test token and auth cookies, injects origin verify header', async () => {
  const { handler } = makeHandler();
  const res = await handler(
    makeEvent({
      uri: '/api/releaseInfo',
      headers: {
        [TEST_BYPASS_HEADER]: [{ key: 'X-Agr-Test-Token', value: TEST_BYPASS_VALUE }],
        cookie: [{ key: 'Cookie', value: `${ID_COOKIE}=old; theme=dark` }],
      },
    })
  );
  assert.equal(res.uri, '/api/releaseInfo');
  assert.equal(res.headers[ORIGIN_VERIFY_HEADER][0].value, TEST_ORIGIN_VERIFY);
  assert.equal(res.headers[TEST_BYPASS_HEADER], undefined);
  assert.equal(res.headers.cookie[0].value, 'theme=dark');
});

test('Direct-origin paths are rewritten for their target and do not receive the origin verify secret', async () => {
  const { handler } = makeHandler();
  const cases = {
    '/jbrowse2/': '/',
    '/jbrowse2/static/js/main.js': '/static/js/main.js',
    '/jbrowse/worms/jbrowse2/config.json': '/config.json',
    '/jbrowse/worms/protein/': '/',
    '/jbrowse/worms/jbrowse/index.html': '/jbrowse/index.html',
    '/jbrowse/worms/jbrowse-simple/': '/jbrowse-simple/',
    '/spell/sgd/search': '/spell/sgd/search',
    '/spell/wb/': '/spell/wb/',
    '/gene-list-explorer/': '/gene-list-explorer/',
    '/gene-list-explorer/sgd/': '/gene-list-explorer/sgd/',
  };
  for (const [uri, expected] of Object.entries(cases)) {
    const res = await handler(
      makeEvent({
        uri,
        querystring: 'assembly=Mus_musculus',
        headers: { [TEST_BYPASS_HEADER]: [{ key: 'X-Agr-Test-Token', value: TEST_BYPASS_VALUE }] },
      })
    );
    assert.equal(res.uri, expected, uri);
    assert.equal(res.querystring, 'assembly=Mus_musculus');
    assert.equal(res.headers[ORIGIN_VERIFY_HEADER], undefined);
    assert.equal(res.headers[TEST_BYPASS_HEADER], undefined);
  }
});

test('Paths without a direct-origin prefix still go to Amplify unchanged', async () => {
  const { handler } = makeHandler();
  for (const uri of [
    '/jbrowse2',
    '/jbrowsedata/RGDJBrowse/x',
    '/spell/sgd',
    '/spell/SGD/',
    '/gene-list-explorer',
    '/gene/RGD:3001',
  ]) {
    const res = await handler(
      makeEvent({ uri, headers: { [TEST_BYPASS_HEADER]: [{ key: 'X-Agr-Test-Token', value: TEST_BYPASS_VALUE }] } })
    );
    assert.equal(res.uri, uri);
    assert.equal(res.headers[ORIGIN_VERIFY_HEADER][0].value, TEST_ORIGIN_VERIFY);
  }
});

test('Direct-origin paths still require sign-in, which returns to the original path', async () => {
  const { handler } = makeHandler();
  const res = await handler(
    makeEvent({ uri: '/jbrowse2/', headers: { accept: [{ key: 'Accept', value: 'text/html' }] } })
  );
  assert.equal(res.status, '302');
  assert.ok(res.headers.location[0].value.startsWith(AUTHORIZE_URL));
  const oauthCookie = res.headers['set-cookie'].map((c) => c.value).find((v) => v.startsWith(`${OAUTH_COOKIE}=`));
  const payload = oauthCookie.slice(OAUTH_COOKIE.length + 1).split(';')[0];
  const decoded = decodeURIComponent(payload);
  assert.ok(decoded.includes('/jbrowse2/') || Buffer.from(decoded, 'base64url').toString().includes('/jbrowse2/'));
});

test('Invalid x-agr-test-token does not bypass authentication', async () => {
  const { handler } = makeHandler();
  const res = await handler(
    makeEvent({
      uri: '/api/releaseInfo',
      headers: {
        [TEST_BYPASS_HEADER]: [{ key: 'X-Agr-Test-Token', value: 'wrong-value' }],
      },
    })
  );
  assert.equal(res.status, '401');
});

test('Valid RS256 ID token forwards request, strips auth cookies across multiple headers, injects origin secret', async () => {
  const nowSec = 1_800_000_000;
  const idToken = signJwt({
    iss: ISSUER,
    aud: TEST_CLIENT_ID,
    token_use: 'id',
    sub: 'user-123',
    exp: nowSec + 3600,
  });
  const { handler } = makeHandler({ nowSec });
  const res = await handler(
    makeEvent({
      uri: '/api/gene/HGNC:1100',
      headers: {
        cookie: [
          { key: 'Cookie', value: `${ID_COOKIE}=${idToken}` },
          { key: 'Cookie', value: `${REFRESH_COOKIE}=ref-tok; prefs=compact` },
        ],
      },
    })
  );
  assert.equal(res.uri, '/api/gene/HGNC:1100');
  assert.equal(res.headers[ORIGIN_VERIFY_HEADER][0].value, TEST_ORIGIN_VERIFY);
  assert.equal(res.headers.cookie[0].value, 'prefs=compact');
});

test('JWT validation rejects tampered signature, wrong aud, wrong iss, and access token_use', async () => {
  const nowSec = 1_800_000_000;
  const { handler } = makeHandler({ nowSec });
  const badTokens = [
    signJwt(
      { iss: ISSUER, aud: TEST_CLIENT_ID, token_use: 'id', exp: nowSec + 3600 },
      { kid: 'test-kid-1' },
      privateKey2
    ),
    signJwt({ iss: ISSUER, aud: 'other-client', token_use: 'id', exp: nowSec + 3600 }),
    signJwt({ iss: 'https://evil.example', aud: TEST_CLIENT_ID, token_use: 'id', exp: nowSec + 3600 }),
    signJwt({ iss: ISSUER, aud: TEST_CLIENT_ID, token_use: 'access', exp: nowSec + 3600 }),
  ];
  for (const token of badTokens) {
    const res = await handler(
      makeEvent({
        uri: '/api/releaseInfo',
        headers: { cookie: [{ key: 'Cookie', value: `${ID_COOKIE}=${token}` }] },
      })
    );
    assert.equal(res.status, '401');
  }
});

test('Unknown kid triggers JWKS refresh after cooldown and rate-limits rapid misses', async () => {
  const nowSec = 1_800_000_000;
  let jwksFetchCount = 0;
  const { handler, advanceMs } = makeHandler({
    nowSec,
    jwksKeys: () => {
      jwksFetchCount += 1;
      return jwksFetchCount === 1 ? [testJwk] : [testJwk, testJwk2];
    },
  });

  const tok1 = signJwt({ iss: ISSUER, aud: TEST_CLIENT_ID, token_use: 'id', exp: nowSec + 3600 });
  const res1 = await handler(
    makeEvent({
      uri: '/api/releaseInfo',
      headers: { cookie: [{ key: 'Cookie', value: `${ID_COOKIE}=${tok1}` }] },
    })
  );
  assert.equal(res1.uri, '/api/releaseInfo');
  assert.equal(jwksFetchCount, 1);

  // Within 60s cooldown, unknown kid should NOT re-fetch JWKS.
  const tok2 = signJwt(
    { iss: ISSUER, aud: TEST_CLIENT_ID, token_use: 'id', exp: nowSec + 3600 },
    { kid: 'test-kid-2' },
    privateKey2
  );
  const resBlocked = await handler(
    makeEvent({
      uri: '/api/releaseInfo',
      headers: { cookie: [{ key: 'Cookie', value: `${ID_COOKIE}=${tok2}` }] },
    })
  );
  assert.equal(resBlocked.status, '401');
  assert.equal(jwksFetchCount, 1);

  // After 61s cooldown, unknown kid refreshes JWKS and succeeds.
  advanceMs(61_000);
  const resAllowed = await handler(
    makeEvent({
      uri: '/api/releaseInfo',
      headers: { cookie: [{ key: 'Cookie', value: `${ID_COOKIE}=${tok2}` }] },
    })
  );
  assert.equal(resAllowed.uri, '/api/releaseInfo');
  assert.equal(jwksFetchCount, 2);
});

test('Expired ID token with valid refresh token silently refreshes and replays GET with 302', async () => {
  const nowSec = 1_800_000_000;
  const expiredId = signJwt({
    iss: ISSUER,
    aud: TEST_CLIENT_ID,
    token_use: 'id',
    exp: nowSec - 10,
  });
  const freshId = signJwt({
    iss: ISSUER,
    aud: TEST_CLIENT_ID,
    token_use: 'id',
    exp: nowSec + 86400,
  });
  const { handler, mockFetch } = makeHandler({
    nowSec,
    tokenResponse: { id_token: freshId },
  });
  const res = await handler(
    makeEvent({
      uri: '/gene/HGNC:1100',
      querystring: 'view=full',
      headers: {
        cookie: [{ key: 'Cookie', value: `${ID_COOKIE}=${expiredId}; ${REFRESH_COOKIE}=valid-ref` }],
      },
    })
  );
  assert.equal(res.status, '302');
  assert.equal(res.headers.location[0].value, '/gene/HGNC:1100?view=full');
  assert.ok(res.headers['set-cookie'][0].value.startsWith(`${ID_COOKIE}=${freshId};`));
  assert.ok(mockFetch.calls.some((c) => c.url === TOKEN_URL));
});

test('Expired ID token with valid refresh token replays POST with 307 to preserve method and body', async () => {
  const nowSec = 1_800_000_000;
  const freshId = signJwt({
    iss: ISSUER,
    aud: TEST_CLIENT_ID,
    token_use: 'id',
    exp: nowSec + 86400,
  });
  const { handler } = makeHandler({
    nowSec,
    tokenResponse: { id_token: freshId },
  });
  const res = await handler(
    makeEvent({
      uri: '/api/search',
      method: 'POST',
      headers: {
        cookie: [{ key: 'Cookie', value: `${REFRESH_COOKIE}=valid-ref` }],
      },
    })
  );
  assert.equal(res.status, '307');
  assert.equal(res.headers.location[0].value, '/api/search');
});

test('Transient Cognito 503/429 during refresh returns 503 without clearing 90-day refresh cookie', async () => {
  for (const status of [429, 500, 503]) {
    const { handler } = makeHandler({ tokenStatus: status, tokenResponse: { error: 'server_error' } });
    const res = await handler(
      makeEvent({
        uri: '/gene/HGNC:1100',
        headers: {
          cookie: [{ key: 'Cookie', value: `${REFRESH_COOKIE}=valid-ref` }],
        },
      })
    );
    assert.equal(res.status, '503');
    assert.equal(res.headers['set-cookie'], undefined);
  }
});

test('Revoked refresh token (400) clears stale cookies and returns 401 on /api/*', async () => {
  const { handler } = makeHandler({ tokenStatus: 400, tokenResponse: { error: 'invalid_grant' } });
  const res = await handler(
    makeEvent({
      uri: '/api/releaseInfo',
      headers: {
        cookie: [{ key: 'Cookie', value: `${REFRESH_COOKIE}=revoked-ref` }],
      },
    })
  );
  assert.equal(res.status, '401');
  assert.ok(
    res.headers['set-cookie'].some((c) => c.value.includes(`${REFRESH_COOKIE}=;`) && c.value.includes('Max-Age=0'))
  );
});

test('SSM loadConfig caches parameters and returns 503 when required parameters are missing', async () => {
  let ssmCalls = 0;
  const mockFetchSsm = async () => {
    ssmCalls += 1;
    return {
      Parameters: [
        { Name: SSM_PARAMS.clientId, Value: TEST_CLIENT_ID },
        { Name: SSM_PARAMS.originVerifySecret, Value: TEST_ORIGIN_VERIFY },
        { Name: SSM_PARAMS.testBypassToken, Value: TEST_BYPASS_VALUE },
      ],
    };
  };
  const { handler } = makeHandler({
    useSsm: true,
    fetchSsmParameters: mockFetchSsm,
  });

  const r1 = await handler(makeEvent({ uri: '/api/releaseInfo' }));
  const r2 = await handler(makeEvent({ uri: '/api/releaseInfo' }));
  assert.equal(r1.status, '401');
  assert.equal(r2.status, '401');
  assert.equal(ssmCalls, 1);

  const missingHandler = makeHandler({
    useSsm: true,
    fetchSsmParameters: async () => ({ Parameters: [] }),
  }).handler;
  const r3 = await missingHandler(makeEvent({ uri: '/api/releaseInfo' }));
  assert.equal(r3.status, '503');
  assert.equal(JSON.parse(r3.body).error, 'auth_unavailable');
});

test('Callback exchanges code with PKCE, sets 90-day refresh cookie, and redirects safely', async () => {
  const nowSec = 1_800_000_000;
  const freshId = signJwt({
    iss: ISSUER,
    aud: TEST_CLIENT_ID,
    token_use: 'id',
    exp: nowSec + 86400,
  });
  const { handler } = makeHandler({
    nowSec,
    tokenResponse: { id_token: freshId, refresh_token: 'fresh-refresh-90d' },
  });
  const oauthCookie = b64url(
    JSON.stringify({
      state: 'expected-state-value',
      verifier: 'pkce-verifier-value',
      redirect: '/gene/HGNC:1100?tab=disease',
    })
  );
  const res = await handler(
    makeEvent({
      uri: CALLBACK_PATH,
      querystring: 'code=auth-code-123&state=expected-state-value',
      headers: {
        cookie: [{ key: 'Cookie', value: `${OAUTH_COOKIE}=${oauthCookie}` }],
      },
    })
  );
  assert.equal(res.status, '302');
  assert.equal(res.headers.location[0].value, '/gene/HGNC:1100?tab=disease');
  const setCookies = res.headers['set-cookie'].map((c) => c.value);
  assert.ok(setCookies.some((c) => c.startsWith(`${ID_COOKIE}=${freshId};`) && c.includes('Max-Age=86400')));
  assert.ok(
    setCookies.some(
      (c) => c.startsWith(`${REFRESH_COOKIE}=fresh-refresh-90d;`) && c.includes(`Max-Age=${REFRESH_MAX_AGE_SEC}`)
    )
  );
  assert.ok(setCookies.some((c) => c.startsWith(`${OAUTH_COOKIE}=;`) && c.includes('Max-Age=0')));
});

test('Callback rejects mismatched state and does not reflect arbitrary error_description', async () => {
  const { handler } = makeHandler();
  const oauthCookie = b64url(JSON.stringify({ state: 'good-state', verifier: 'v', redirect: '//evil.example/phish' }));
  const res = await handler(
    makeEvent({
      uri: CALLBACK_PATH,
      querystring: 'code=abc&state=bad-state',
      headers: { cookie: [{ key: 'Cookie', value: `${OAUTH_COOKIE}=${oauthCookie}` }] },
    })
  );
  assert.equal(res.status, '403');

  const errRes = await handler(
    makeEvent({
      uri: CALLBACK_PATH,
      querystring: 'error=access_denied&error_description=Visit%20evil.example',
    })
  );
  assert.equal(errRes.status, '403');
  assert.doesNotMatch(errRes.body, /evil\.example/);
});

test('Callback sanitizes unsafe open-redirect path to /', async () => {
  const nowSec = 1_800_000_000;
  const freshId = signJwt({
    iss: ISSUER,
    aud: TEST_CLIENT_ID,
    token_use: 'id',
    exp: nowSec + 86400,
  });
  const { handler } = makeHandler({
    nowSec,
    tokenResponse: { id_token: freshId, refresh_token: 'r' },
  });
  const oauthCookie = b64url(JSON.stringify({ state: 's1', verifier: 'v1', redirect: '//evil.example/steal' }));
  const res = await handler(
    makeEvent({
      uri: CALLBACK_PATH,
      querystring: 'code=abc&state=s1',
      headers: { cookie: [{ key: 'Cookie', value: `${OAUTH_COOKIE}=${oauthCookie}` }] },
    })
  );
  assert.equal(res.status, '302');
  assert.equal(res.headers.location[0].value, '/');
});

test('Logout clears cookies and redirects to Cognito logout endpoint', async () => {
  const { handler } = makeHandler();
  const res = await handler(makeEvent({ uri: LOGOUT_PATH }));
  assert.equal(res.status, '302');
  assert.ok(res.headers.location[0].value.startsWith(`${LOGOUT_URL}?`));
  assert.equal(res.headers['set-cookie'].length, 3);
});
