const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const storageKey = 'sb-example-auth-token';
const serverNow = 1800000000;
const user = { id: 'fixture-reader' };
function fixtureSession(sessionId, expiry) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ sub: user.id, session_id: sessionId, exp: expiry });
  return { user, token_type: 'bearer', expires_at: expiry, expires_in: 3600,
    access_token: [header, payload, 'fixture'].join('.'), refresh_token: 'fixture-refresh' };
}
const expired = fixtureSession('original-sign-in', serverNow - 1800);
const renewed = fixtureSession('original-sign-in', serverNow + 3600);
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' }
});
const expiryError = () => json({ code: 'PGRST301', message: 'JWT expired' }, 401);

function fixture(reply) {
  // The vendored SDK sees 10:00 while the simulated resource server sees 12:00.
  class LaptopDate extends Date { static now() { return (serverNow - 7200) * 1000; } }
  const store = new Map([[storageKey, JSON.stringify(expired)]]);
  const requests = [];
  const status = { classList: { toggle() {} } };
  const context = {
    console, URL, URLSearchParams, Headers, Request, Response, WebSocket, AbortController,
    Blob, FormData, TextEncoder, TextDecoder, crypto: globalThis.crypto, atob, btoa,
    setTimeout, clearTimeout, setInterval, clearInterval, Date: LaptopDate,
    location: new URL('https://example.test/'), addEventListener() {}, removeEventListener() {},
    document: { visibilityState: 'hidden', getElementById: () => status },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k) },
    $: () => ({ ready() {}, on() {} }), sHistory: [],
    SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'fixture-anon',
    authIsConfigured: () => true,
    fetch: async (url, options) => {
      const request = { path: new URL(url).pathname, method: options.method,
        bearer: new Headers(options.headers).get('Authorization') };
      requests.push(request);
      return reply(request, store);
    }
  };
  context.window = context;
  vm.createContext(context);
  for (const file of ['lib/supabase.min.js', 'auth/auth.js', 'auth/history-sync.js', 'auth/profile-features.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  context.authApplyUser(user);
  return { context, requests, store, status };
}

test('a slow clock restores history, saved entries, submissions and presets with one SDK refresh', async () => {
  const f = fixture(req => {
    if (req.path === '/auth/v1/token') return json(renewed);
    if (req.bearer === 'Bearer ' + expired.access_token) return expiryError();
    assert.equal(req.bearer, 'Bearer ' + renewed.access_token);
    return json(req.path.endsWith('/history_entries') ? [{ phrase: 'saved fixture', position: 0 }] : []);
  });
  const { context: c } = f;
  const old = await c.getAuthClient().auth.getSession();
  assert.equal(old.data.session.access_token, expired.access_token, 'the local clock still accepts the stale session');
  const [, rows] = await Promise.all([c.histSyncLoad(), c.entriesSearch('', 200), c.submissionsList(200), c.presetsList()]);
  assert.equal(rows[0].phrase, 'saved fixture');
  assert.deepEqual(c.sHistory, ['saved fixture']);
  assert.equal(c.histSyncLoaded, true);
  assert.match(f.status.textContent, /Restored/);
  assert.equal(f.requests.filter(r => r.path === '/auth/v1/token').length, 1);
  assert.equal(f.requests.filter(r => r.method === 'GET').length, 8);
  assert.equal(JSON.parse(f.store.get(storageKey)).access_token, renewed.access_token);
});

test('persistent expiry stops after one replay and keeps local phrases and the history save gate intact', async () => {
  const f = fixture(r => r.path === '/auth/v1/token' ? json(renewed) : expiryError());
  f.context.sHistory.push('unsynced fixture');
  await f.context.histSyncLoad();
  assert.deepEqual(f.context.sHistory, ['unsynced fixture']);
  assert.equal(f.context.histSyncLoaded, false);
  assert.equal(await f.context.histSyncSave(), false);
  assert.equal(f.requests.length, 3);
});

test('a late expiry response cannot replay across sign-out or another sign-in', async () => {
  for (const replacement of [null, fixtureSession('different-sign-in', serverNow + 3600)]) {
    const f = fixture((req, store) => {
      if (replacement) store.set(storageKey, JSON.stringify(replacement));
      else store.delete(storageKey);
      return expiryError();
    });
    await assert.rejects(f.context.presetsList(), { message: 'JWT expired' });
    assert.equal(f.requests.length, 1);
  }
});

test('ordinary 401s, writes, anonymous reads and other endpoints pass through untouched', async () => {
  const f = fixture(r => r.path.endsWith('/forbidden') ? json({ message: 'permission denied' }, 401) : expiryError());
  for (const [method, url, credential] of [
    ['GET', '/rest/v1/forbidden', expired.access_token],
    ['POST', '/rest/v1/rpc/history_entries_sync', expired.access_token],
    ['GET', '/rest/v1/profiles', 'fixture-anon'],
    ['GET', '/auth/v1/user', expired.access_token],
    ['GET', 'https://unrelated.test/rest/v1/example', expired.access_token]
  ]) {
    const response = await f.context.authFetch(new URL(url, f.context.SUPABASE_URL), {
      method, headers: { Authorization: 'Bearer ' + credential }
    });
    assert.equal(response.status, 401);
    assert.ok((await response.json()).message, 'original error body is still readable');
  }
  assert.equal(f.requests.length, 5);
});

test('a sign-out while the retried history read is on the wire discards its rows', async () => {
  const f = fixture((r, store) => {
    if (r.path === '/auth/v1/token') return json(renewed);
    if (r.bearer === 'Bearer ' + expired.access_token) return expiryError();
    store.delete(storageKey);
    return json([{ phrase: 'previous account', position: 0 }]);
  });
  await f.context.histSyncLoad();
  assert.deepEqual(f.context.sHistory, []);
  assert.equal(f.context.histSyncLoaded, false);
  assert.equal(f.requests.length, 3);
});

test('revoked refresh credentials leave the original error readable and local history intact', async () => {
  const f = fixture(r => r.path === '/auth/v1/token'
    ? json({ error: 'invalid_grant', message: 'Session revoked' }, 400) : expiryError());
  f.context.sHistory.push('local draft');
  await f.context.histSyncLoad();
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.context.sHistory, ['local draft']);
  assert.equal(f.context.histSyncLoaded, false);
});
