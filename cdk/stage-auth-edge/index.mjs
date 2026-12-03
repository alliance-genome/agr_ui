import crypto from 'node:crypto';
import fs from 'node:fs';

export const REGION = 'us-east-1';
export const USER_POOL_ID = 'us-east-1_d3eK6SYpI';
export const COGNITO_DOMAIN = 'auth.alliancegenome.org';
export const STAGE_HOST = 'stage.alliancegenome.org';
export const ISSUER = `https://cognito-idp.${REGION}.amazonaws.com/${USER_POOL_ID}`;
export const JWKS_URL = `${ISSUER}/.well-known/jwks.json`;
export const TOKEN_URL = `https://${COGNITO_DOMAIN}/oauth2/token`;
export const AUTHORIZE_URL = `https://${COGNITO_DOMAIN}/oauth2/authorize`;
export const LOGOUT_URL = `https://${COGNITO_DOMAIN}/logout`;
export const CALLBACK_PATH = '/_auth/callback';
export const LOGOUT_PATH = '/_auth/logout';
export const REDIRECT_URI = `https://${STAGE_HOST}${CALLBACK_PATH}`;

// __Host- prefix locks cookies to stage.alliancegenome.org (Secure, Path=/, no Domain attribute).
export const ID_COOKIE = '__Host-agr_stage_id';
export const REFRESH_COOKIE = '__Host-agr_stage_refresh';
export const OAUTH_COOKIE = '__Host-agr_stage_oauth';
const AUTH_COOKIE_NAMES = new Set([ID_COOKIE, REFRESH_COOKIE, OAUTH_COOKIE]);

export const ORIGIN_VERIFY_HEADER = 'x-stage-origin-verify';
export const TEST_BYPASS_HEADER = 'x-agr-test-token';

export const ID_MAX_AGE_SEC = 24 * 60 * 60; // 24 hours (Cognito max ID token TTL)
export const REFRESH_MAX_AGE_SEC = 90 * 24 * 60 * 60; // 90 days
export const OAUTH_MAX_AGE_SEC = 900; // 15 minutes
const CONFIG_TTL_MS = 5 * 60 * 1000;
const JWKS_TTL_MS = 60 * 60 * 1000;
const JWKS_MIN_REFRESH_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 3500;
const MAX_REDIRECT_LEN = 1500;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

export const SSM_PARAMS = {
  clientId: '/agr-ui-stage/edge-auth-client-id',
  originVerifySecret: '/agr-ui-stage/origin-verify-secret',
  testBypassToken: '/agr-ui-stage/test-bypass-token',
};

// Paths whose target is itself behind CloudFront. Each has its own behavior on the stage distribution
// (see amplify-stage-stack.ts) that skips Amplify, because CloudFront rejects a third chained distribution.
const DIRECT_ROUTES = JSON.parse(fs.readFileSync(new URL('./direct-routes.json', import.meta.url), 'utf8'));

function logError(step, err) {
  console.error('stage-auth:', step, err?.name || 'Error', err?.message || 'unknown');
}

function base64UrlEncode(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function safeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || b.length === 0) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeSameOriginLocation(uri, querystring) {
  const raw = querystring ? `${uri}?${querystring}` : uri;
  if (
    typeof raw !== 'string' ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.startsWith('/\\') ||
    CONTROL_CHAR_RE.test(raw)
  ) {
    return '/';
  }
  return raw;
}

function sanitizeRedirectPath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0 || rawPath.length > MAX_REDIRECT_LEN) {
    return '/';
  }
  if (
    !rawPath.startsWith('/') ||
    rawPath.startsWith('//') ||
    rawPath.startsWith('/\\') ||
    rawPath.startsWith('/_auth/') ||
    rawPath === '/_auth' ||
    CONTROL_CHAR_RE.test(rawPath)
  ) {
    return '/';
  }
  return rawPath;
}

function getHeader(headers, name) {
  const entries = headers?.[name.toLowerCase()];
  if (!Array.isArray(entries) || entries.length === 0) {
    return '';
  }
  return entries[0]?.value ?? '';
}

function parseCookies(headers) {
  const result = {};
  const entries = headers?.cookie;
  if (!Array.isArray(entries)) {
    return result;
  }
  for (const entry of entries) {
    const raw = entry?.value ?? '';
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (key) {
        result[key] = val;
      }
    }
  }
  return result;
}

function stripAuthCookies(headers) {
  const entries = headers?.cookie;
  if (!Array.isArray(entries)) {
    return;
  }
  const keptParts = [];
  for (const entry of entries) {
    const raw = entry?.value ?? '';
    for (const part of raw.split(';')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf('=');
      const key = idx > 0 ? trimmed.slice(0, idx).trim() : trimmed;
      if (!AUTH_COOKIE_NAMES.has(key)) {
        keptParts.push(trimmed);
      }
    }
  }
  if (keptParts.length === 0) {
    delete headers.cookie;
  } else {
    headers.cookie = [{ key: 'Cookie', value: keptParts.join('; ') }];
  }
}

function makeCookie(name, value, maxAgeSec) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

function clearAuthCookieHeaders() {
  return [
    { key: 'Set-Cookie', value: makeCookie(ID_COOKIE, '', 0) },
    { key: 'Set-Cookie', value: makeCookie(REFRESH_COOKIE, '', 0) },
    { key: 'Set-Cookie', value: makeCookie(OAUTH_COOKIE, '', 0) },
  ];
}

function redirectResponse(status, location, setCookies = []) {
  const headers = {
    location: [{ key: 'Location', value: location }],
    'cache-control': [{ key: 'Cache-Control', value: 'no-store' }],
  };
  if (setCookies.length > 0) {
    headers['set-cookie'] = setCookies;
  }
  return {
    status: String(status),
    statusDescription: status === 307 ? 'Temporary Redirect' : 'Found',
    headers,
  };
}

function jsonResponse(status, statusDescription, payload, setCookies = []) {
  const headers = {
    'content-type': [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }],
    'cache-control': [{ key: 'Cache-Control', value: 'no-store' }],
  };
  if (setCookies.length > 0) {
    headers['set-cookie'] = setCookies;
  }
  return {
    status: String(status),
    statusDescription,
    headers,
    body: JSON.stringify(payload),
  };
}

function htmlResponse(status, statusDescription, html, setCookies = []) {
  const headers = {
    'content-type': [{ key: 'Content-Type', value: 'text/html; charset=utf-8' }],
    'cache-control': [{ key: 'Cache-Control', value: 'no-store' }],
  };
  if (setCookies.length > 0) {
    headers['set-cookie'] = setCookies;
  }
  return {
    status: String(status),
    statusDescription,
    headers,
    body: html,
  };
}

function isNonNavigationRequest(request) {
  const uri = request.uri || '/';
  const method = (request.method || 'GET').toUpperCase();
  if (uri === '/api' || uri.startsWith('/api/')) {
    return true;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    return true;
  }
  const fetchDest = getHeader(request.headers, 'sec-fetch-dest').toLowerCase();
  if (fetchDest && fetchDest !== 'document') {
    return true;
  }
  return false;
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export async function fetchSsmParameters(
  names,
  { fetchImpl = globalThis.fetch, nowMs = () => Date.now(), env = process.env } = {}
) {
  const accessKeyId = env.AWS_ACCESS_KEY_ID || '';
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY || '';
  const sessionToken = env.AWS_SESSION_TOKEN || '';
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('Missing AWS credentials in Lambda runtime environment');
  }

  const host = `ssm.${REGION}.amazonaws.com`;
  const target = 'AmazonSSM.GetParameters';
  const contentType = 'application/x-amz-json-1.1';
  const body = JSON.stringify({ Names: names, WithDecryption: true });

  const iso = new Date(nowMs()).toISOString().replace(/[:-]|\.\d{3}/g, '');
  const amzDate = iso;
  const dateStamp = iso.slice(0, 8);

  const headersToSign = {
    'content-type': contentType,
    host,
    'x-amz-date': amzDate,
    ...(sessionToken ? { 'x-amz-security-token': sessionToken } : {}),
    'x-amz-target': target,
  };
  const sortedKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const payloadHash = sha256Hex(body);

  const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const credentialScope = `${dateStamp}/${REGION}/ssm/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`;

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, REGION);
  const kService = hmacSha256(kRegion, 'ssm');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const requestHeaders = {
    'Content-Type': contentType,
    'X-Amz-Date': amzDate,
    'X-Amz-Target': target,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (sessionToken) {
    requestHeaders['X-Amz-Security-Token'] = sessionToken;
  }

  const res = await fetchImpl(`https://${host}/`, {
    method: 'POST',
    headers: requestHeaders,
    body,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`SSM GetParameters failed with status ${res.status}`);
  }
  return res.json();
}

export function createEdgeAuthHandler(deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const nowMs = deps.nowMs ?? (() => Date.now());
  const randomBytes = deps.randomBytes ?? crypto.randomBytes;
  const ssmFetchImpl = deps.fetchSsmParameters ?? fetchSsmParameters;

  let configCache = null;
  let configFetchedAt = 0;

  let jwksCache = null;
  let jwksFetchedAt = 0;

  async function loadConfig() {
    if (deps.getConfig) {
      return deps.getConfig();
    }
    const now = nowMs();
    if (configCache && now - configFetchedAt < CONFIG_TTL_MS) {
      return configCache;
    }
    try {
      const resp = await ssmFetchImpl(
        [SSM_PARAMS.clientId, SSM_PARAMS.originVerifySecret, SSM_PARAMS.testBypassToken],
        { fetchImpl, nowMs }
      );
      const byName = {};
      for (const param of resp.Parameters ?? []) {
        if (param.Name && typeof param.Value === 'string') {
          byName[param.Name] = param.Value;
        }
      }
      const clientId = byName[SSM_PARAMS.clientId] || '';
      const originVerifySecret = byName[SSM_PARAMS.originVerifySecret] || '';
      const testBypassToken = byName[SSM_PARAMS.testBypassToken] || '';
      if (!clientId || !originVerifySecret) {
        throw new Error('Missing required stage auth SSM parameters');
      }
      configCache = { clientId, originVerifySecret, testBypassToken };
      configFetchedAt = now;
      return configCache;
    } catch (err) {
      logError('loadConfig', err);
      if (configCache) {
        return configCache;
      }
      throw err;
    }
  }

  async function getPublicKeyForKid(kid) {
    const now = nowMs();
    const needsInitialLoad = !jwksCache || now - jwksFetchedAt >= JWKS_TTL_MS;
    const canRefreshForUnknownKid = jwksCache && !jwksCache.has(kid) && now - jwksFetchedAt >= JWKS_MIN_REFRESH_MS;

    if (needsInitialLoad || canRefreshForUnknownKid) {
      try {
        const res = await fetchImpl(JWKS_URL, {
          method: 'GET',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
          throw new Error(`JWKS fetch failed with status ${res.status}`);
        }
        const body = await res.json();
        const nextMap = new Map();
        for (const jwk of body.keys ?? []) {
          if (jwk.kid && jwk.kty === 'RSA') {
            nextMap.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
          }
        }
        if (nextMap.size > 0) {
          jwksCache = nextMap;
          jwksFetchedAt = now;
        } else if (!jwksCache) {
          throw new Error('JWKS response contained no RSA keys');
        }
      } catch (err) {
        logError('getPublicKeyForKid', err);
        if (!jwksCache) {
          throw err;
        }
      }
    }
    return jwksCache?.get(kid) ?? null;
  }

  async function verifyIdToken(token, clientId, skewSec = 30) {
    if (typeof token !== 'string' || !token) {
      return null;
    }
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }
    let header;
    let payload;
    try {
      header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
      payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
    } catch {
      return null;
    }
    if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
      return null;
    }
    if (payload?.iss !== ISSUER || payload?.aud !== clientId || payload?.token_use !== 'id') {
      return null;
    }
    const nowSec = Math.floor(nowMs() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec + skewSec) {
      return null;
    }
    if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 60) {
      return null;
    }
    const pubKey = await getPublicKeyForKid(header.kid);
    if (!pubKey) {
      return null;
    }
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sigOk = verifier.verify(pubKey, base64UrlDecode(parts[2]));
    return sigOk ? payload : null;
  }

  async function exchangeToken(params) {
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.status === 400 || res.status === 401) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Cognito token endpoint returned status ${res.status}`);
    }
    return res.json();
  }

  function startLoginRedirect(request, clientId, clearExistingCookies = false) {
    const state = base64UrlEncode(randomBytes(32));
    const verifier = base64UrlEncode(randomBytes(32));
    const challenge = base64UrlEncode(crypto.createHash('sha256').update(verifier).digest());
    const fullPath = request.querystring ? `${request.uri}?${request.querystring}` : request.uri;
    const redirect = sanitizeRedirectPath(fullPath);

    const oauthPayload = base64UrlEncode(JSON.stringify({ state, verifier, redirect }));
    const cookies = clearExistingCookies
      ? [
          { key: 'Set-Cookie', value: makeCookie(ID_COOKIE, '', 0) },
          { key: 'Set-Cookie', value: makeCookie(REFRESH_COOKIE, '', 0) },
          { key: 'Set-Cookie', value: makeCookie(OAUTH_COOKIE, oauthPayload, OAUTH_MAX_AGE_SEC) },
        ]
      : [{ key: 'Set-Cookie', value: makeCookie(OAUTH_COOKIE, oauthPayload, OAUTH_MAX_AGE_SEC) }];

    const authorizeParams = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    return redirectResponse(302, `${AUTHORIZE_URL}?${authorizeParams.toString()}`, cookies);
  }

  async function handleCallback(request, config) {
    const qs = new URLSearchParams(request.querystring || '');
    const oauthError = qs.get('error');
    if (oauthError) {
      return htmlResponse(
        403,
        'Forbidden',
        '<!doctype html><html><body><h1>Sign-in failed</h1><p>Authentication could not be completed.</p><p><a href="/">Try again</a></p></body></html>',
        [{ key: 'Set-Cookie', value: makeCookie(OAUTH_COOKIE, '', 0) }]
      );
    }

    const code = qs.get('code') || '';
    const state = qs.get('state') || '';
    const cookies = parseCookies(request.headers);
    const rawOauth = cookies[OAUTH_COOKIE];
    if (!code || !state || !rawOauth) {
      return startLoginRedirect({ uri: '/', querystring: '' }, config.clientId, true);
    }

    let oauthData;
    try {
      oauthData = JSON.parse(base64UrlDecode(rawOauth).toString('utf8'));
    } catch {
      return startLoginRedirect({ uri: '/', querystring: '' }, config.clientId, true);
    }

    if (!safeEqualString(state, oauthData?.state) || typeof oauthData?.verifier !== 'string' || !oauthData.verifier) {
      return htmlResponse(
        403,
        'Forbidden',
        '<!doctype html><html><body><h1>Invalid sign-in state</h1><p><a href="/">Try signing in again</a></p></body></html>',
        [{ key: 'Set-Cookie', value: makeCookie(OAUTH_COOKIE, '', 0) }]
      );
    }

    const tokens = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: config.clientId,
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: oauthData.verifier,
    });
    if (!tokens?.id_token) {
      return htmlResponse(
        403,
        'Forbidden',
        '<!doctype html><html><body><h1>Authentication failed</h1><p><a href="/">Try signing in again</a></p></body></html>',
        clearAuthCookieHeaders()
      );
    }

    const verified = await verifyIdToken(tokens.id_token, config.clientId, 0);
    if (!verified) {
      return htmlResponse(
        403,
        'Forbidden',
        '<!doctype html><html><body><h1>Invalid authentication token</h1><p><a href="/">Try signing in again</a></p></body></html>',
        clearAuthCookieHeaders()
      );
    }

    const setCookies = [
      { key: 'Set-Cookie', value: makeCookie(ID_COOKIE, tokens.id_token, ID_MAX_AGE_SEC) },
      { key: 'Set-Cookie', value: makeCookie(OAUTH_COOKIE, '', 0) },
    ];
    if (typeof tokens.refresh_token === 'string' && tokens.refresh_token) {
      setCookies.push({
        key: 'Set-Cookie',
        value: makeCookie(REFRESH_COOKIE, tokens.refresh_token, REFRESH_MAX_AGE_SEC),
      });
    }

    const destination = sanitizeRedirectPath(oauthData.redirect);
    return redirectResponse(302, destination, setCookies);
  }

  function forwardToOrigin(request, originVerifySecret) {
    stripAuthCookies(request.headers);
    delete request.headers[TEST_BYPASS_HEADER];
    const directRoute = DIRECT_ROUTES.find((route) => request.uri.startsWith(route.prefix));
    if (directRoute) {
      request.uri = directRoute.originPrefix + request.uri.slice(directRoute.prefix.length);
      return request;
    }
    request.headers[ORIGIN_VERIFY_HEADER] = [{ key: 'X-Stage-Origin-Verify', value: originVerifySecret }];
    return request;
  }

  return async function handler(event) {
    const request = event.Records[0].cf.request;
    request.headers = request.headers || {};

    // Never trust client-supplied origin verification header.
    delete request.headers[ORIGIN_VERIFY_HEADER];

    const method = (request.method || 'GET').toUpperCase();
    if (request.uri === '/robots.txt' && (method === 'GET' || method === 'HEAD')) {
      return {
        status: '200',
        statusDescription: 'OK',
        headers: {
          'content-type': [{ key: 'Content-Type', value: 'text/plain; charset=utf-8' }],
          'cache-control': [{ key: 'Cache-Control', value: 'public, max-age=3600' }],
        },
        body: method === 'HEAD' ? '' : 'User-agent: *\nDisallow: /\n',
      };
    }

    let config;
    try {
      config = await loadConfig();
    } catch (err) {
      logError('handler.loadConfig', err);
      return jsonResponse(503, 'Service Unavailable', {
        error: 'auth_unavailable',
        message: 'Stage authentication service is temporarily unavailable.',
      });
    }

    // Automated release testing bypass header (same token previously allowed by WAF).
    const providedTestToken = getHeader(request.headers, TEST_BYPASS_HEADER);
    if (config.testBypassToken && providedTestToken && safeEqualString(providedTestToken, config.testBypassToken)) {
      return forwardToOrigin(request, config.originVerifySecret);
    }

    if (request.uri === LOGOUT_PATH) {
      const logoutParams = new URLSearchParams({
        client_id: config.clientId,
        logout_uri: `https://${STAGE_HOST}/`,
      });
      return redirectResponse(302, `${LOGOUT_URL}?${logoutParams.toString()}`, clearAuthCookieHeaders());
    }

    if (request.uri === CALLBACK_PATH) {
      try {
        return await handleCallback(request, config);
      } catch (err) {
        logError('handler.callback', err);
        return jsonResponse(503, 'Service Unavailable', {
          error: 'auth_callback_unavailable',
          message: 'Could not complete sign-in. Please try again.',
        });
      }
    }

    const cookies = parseCookies(request.headers);
    const idToken = cookies[ID_COOKIE];
    const refreshToken = cookies[REFRESH_COOKIE];

    if (idToken) {
      try {
        const claims = await verifyIdToken(idToken, config.clientId, 30);
        if (claims) {
          return forwardToOrigin(request, config.originVerifySecret);
        }
      } catch (err) {
        logError('handler.verifyIdToken', err);
        return jsonResponse(503, 'Service Unavailable', {
          error: 'auth_verification_unavailable',
          message: 'Could not verify authentication token. Please retry.',
        });
      }
    }

    // Silently refresh expired ID tokens using the 90-day Cognito refresh token.
    if (refreshToken) {
      try {
        const refreshed = await exchangeToken({
          grant_type: 'refresh_token',
          client_id: config.clientId,
          refresh_token: refreshToken,
        });
        if (refreshed?.id_token) {
          const verified = await verifyIdToken(refreshed.id_token, config.clientId, 0);
          if (verified) {
            const setCookies = [
              {
                key: 'Set-Cookie',
                value: makeCookie(ID_COOKIE, refreshed.id_token, ID_MAX_AGE_SEC),
              },
            ];
            if (typeof refreshed.refresh_token === 'string' && refreshed.refresh_token) {
              setCookies.push({
                key: 'Set-Cookie',
                value: makeCookie(REFRESH_COOKIE, refreshed.refresh_token, REFRESH_MAX_AGE_SEC),
              });
            }
            const replayUrl = sanitizeSameOriginLocation(request.uri, request.querystring);
            const status = method === 'GET' || method === 'HEAD' ? 302 : 307;
            return redirectResponse(status, replayUrl, setCookies);
          }
        }
      } catch (err) {
        logError('handler.refresh', err);
        // Transient Cognito outage/rate-limit: return 503 without clearing the 90-day refresh cookie.
        return jsonResponse(503, 'Service Unavailable', {
          error: 'auth_refresh_unavailable',
          message: 'Could not refresh authentication session. Please retry.',
        });
      }
    }

    const hadStaleCookies = Boolean(idToken || refreshToken);
    if (isNonNavigationRequest(request)) {
      return jsonResponse(
        401,
        'Unauthorized',
        {
          error: 'authentication_required',
          message: `Sign in at https://${STAGE_HOST}/ to access stage.`,
        },
        hadStaleCookies ? clearAuthCookieHeaders() : []
      );
    }

    return startLoginRedirect(request, config.clientId, hadStaleCookies);
  };
}

export const handler = createEdgeAuthHandler();
