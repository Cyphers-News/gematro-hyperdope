const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const profileSource = read('calc/profile-tab.js');
const featuresSource = read('auth/profile-features.js');
const authSource = read('auth/auth.js');
const css = read('auth/auth.css');
const html = read('index.html');
const migrationFile = 'supabase/migrations/20261201000000_leaderboard_pagination.sql';
const settle = () => new Promise(resolve => setImmediate(resolve));

function functionSource(code, name) {
  const start = code.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} exists`);
  const open = code.indexOf('{', start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = open; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) return code.slice(start, i + 1);
  }
  throw new Error(`unterminated function ${name}`);
}

function install(code, context, names) {
  context.window = context;
  vm.createContext(context);
  for (const name of names) vm.runInContext(functionSource(code, name), context, { filename: 'profile pagination slice' });
  return context;
}

test('the additive migration exposes four authenticated, snapshot-bound page functions', () => {
  assert.equal(fs.existsSync(path.join(root, migrationFile)), true, `${migrationFile} exists`);
  const sql = read(migrationFile);
  for (const fn of ['leaderboard_top_page', 'newest_phrases_page', 'phrases_by_reaction_page', 'contributor_phrases_page']) {
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\(`, 'i'));
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([\\s\\S]*?from anon, authenticated, public`, 'i'));
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\([\\s\\S]*?to authenticated`, 'i'));
  }
  assert.equal((sql.match(/security definer/gi) || []).length >= 4, true);
  assert.equal((sql.match(/set search_path = ''/gi) || []).length >= 4, true);
  assert.equal((sql.match(/least\(greatest\(coalesce\(page_size,/gi) || []).length, 4);
  assert.equal((sql.match(/snapshot_at/gi) || []).length > 20, true);
  assert.equal((sql.match(/next_cursor/gi) || []).length >= 4, true);
  assert.equal((sql.match(/has_more/gi) || []).length >= 4, true);
  assert.equal((sql.match(/total_count/gi) || []).length >= 4, true);
  assert.match(sql, /lower\(btrim\([^)]+\)\) collate "C"/i);
  assert.doesNotMatch(sql, /drop function if exists public\.(leaderboard_top|newest_phrases|phrases_by_reaction)\b/i);
});

test('phrase pages carry all reaction counts and viewer-held booleans in the same envelope', () => {
  const sql = read(migrationFile);
  for (const field of ['heart_count', 'like_count', 'laugh_count', 'ccru_count', 'heart_mine', 'like_mine', 'laugh_mine', 'ccru_mine']) {
    assert.match(sql, new RegExp(`'${field}'`, 'i'));
  }
  assert.match(sql, /auth\.uid\(\)/i);
  assert.match(sql, /raise exception 'unknown reaction type'/i);
  assert.match(sql, /raise exception 'unknown reaction order'/i);
  assert.match(sql, /raise exception 'unknown contributor order'/i);
  assert.match(sql, /cursor scope mismatch/i);
});

test('cursor validation rejects null active keys and invalid null flags', () => {
  const sql = read(migrationFile);
  assert.equal((sql.match(/jsonb_typeof\(page_cursor\) is distinct from 'object'/gi) || []).length, 4);
  assert.equal((sql.match(/page_cursor->>'v' is distinct from '1'/gi) || []).length, 4);
  assert.match(sql, /page_cursor->>'kind' is distinct from 'reaction'[\s\S]*?page_cursor->>'reaction' is distinct from reaction_type[\s\S]*?page_cursor->>'mode' is distinct from order_mode/i);
  assert.match(sql, /page_cursor->>'kind' is distinct from 'contributor'[\s\S]*?page_cursor->>'target_user_id' is distinct from target_user_id::text[\s\S]*?page_cursor->>'mode' is distinct from order_mode/i);
  assert.match(sql, /snapshot_at is null or after_submissions is null[\s\S]*?raise exception 'Invalid leaderboard cursor'/i);
  assert.match(sql, /snapshot_at is null or after_created is null or after_id is null[\s\S]*?raise exception 'Invalid newest-phrases cursor'/i);
  assert.match(sql, /order_mode = 'value'[\s\S]*?after_null is null or after_null not in \(0, 1\)[\s\S]*?raise exception 'Invalid reaction cursor'/i);
  assert.match(sql, /order_mode = 'cipher'[\s\S]*?after_null is null or after_null not in \(0, 1\)[\s\S]*?raise exception 'Invalid contributor cursor'/i);
});

test('feature wrappers pass opaque cursors through and normalize one page envelope', async () => {
  const calls = [];
  const page = { rows: [{ submission_id: 's1' }], total_count: 2, next_cursor: { v: 1 }, has_more: true, snapshot_at: 'now' };
  const context = install(featuresSource, {
    authUser: { id: 'u1' },
    getAuthClient: () => ({ rpc(name, args) { calls.push([name, args]); return Promise.resolve({ data: page, error: null }); } })
  }, ['leaderboardPageEnvelope', 'leaderboardTopPage', 'newestPhrasesPage', 'phrasesByReactionPage', 'contributorPhrasesPage']);

  assert.equal((await context.leaderboardTopPage({ v: 1 }, 25)).total_count, 2);
  await context.newestPhrasesPage(null, 40);
  await context.phrasesByReactionPage('heart', 'top', { v: 1 }, 40);
  await context.contributorPhrasesPage('u2', 'az', { v: 1 }, 40);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['leaderboard_top_page', { page_size: 25, page_cursor: { v: 1 } }],
    ['newest_phrases_page', { page_size: 40, page_cursor: null }],
    ['phrases_by_reaction_page', { reaction_type: 'heart', order_mode: 'top', page_size: 40, page_cursor: { v: 1 } }],
    ['contributor_phrases_page', { target_user_id: 'u2', order_mode: 'az', page_size: 40, page_cursor: { v: 1 } }]
  ]);
});

test('page state deduplicates continuation rows and rejects a stale generation', () => {
  const context = install(profileSource, {}, ['profileNewPageState', 'profileRowId', 'profileApplyPage']);
  const state = context.profileNewPageState('reaction:heart:top');
  state.generation = 3;
  assert.equal(context.profileApplyPage(state, {
    rows: [{ submission_id: 'a' }, { submission_id: 'b' }], total_count: 3,
    next_cursor: { v: 1 }, has_more: true, snapshot_at: 't1'
  }, 2), false, 'a response from an old generation is discarded');
  assert.equal(state.rows.length, 0);
  assert.equal(context.profileApplyPage(state, {
    rows: [{ submission_id: 'a' }, { submission_id: 'b' }], total_count: 3,
    next_cursor: { v: 1 }, has_more: true, snapshot_at: 't1'
  }, 3), true);
  assert.equal(context.profileApplyPage(state, {
    rows: [{ submission_id: 'b' }, { submission_id: 'c' }], total_count: 3,
    next_cursor: null, has_more: false, snapshot_at: 't1'
  }, 3), true);
  assert.deepEqual(Array.from(state.rows, row => row.submission_id), ['a', 'b', 'c']);
  assert.equal(state.phase, 'complete');
});

test('one request per key is in flight and a closed generation cannot paint', async () => {
  let release;
  let calls = 0;
  const pending = new Promise(resolve => { release = resolve; });
  const context = install(profileSource, {
    profilePageRequestSeq: 0,
    profilePageFetch() { calls++; return pending; },
    profilePageVisible: () => false,
    profileIngestRowReactions() {},
    profileRenderPageState() {},
    profileRenderPager() {},
    profileAppendPageRows() {},
    profilePageNoun: () => 'phrases'
  }, ['profileRowId', 'profileApplyPage', 'profileLoadPage']);
  const state = {
    key: 'new', kind: 'new', pageSize: 40, rows: [], seen: {}, cursor: null,
    snapshot: null, total: 0, hasMore: false, phase: 'unloaded', error: null,
    generation: 0, request: 0, stale: false, announcement: '', lastAdded: [], lastGroup: null
  };
  context.profileLoadPage(state, true);
  context.profileLoadPage(state, false);
  assert.equal(calls, 1);
  state.generation++;
  release({ rows: [{ submission_id: 'late' }], total_count: 1, next_cursor: null, has_more: false, snapshot_at: 't1' });
  await settle();
  assert.deepEqual(Array.from(state.rows), []);
});

test('a slow contributor sort is visible only while its exact query key is active', () => {
  const recent = { kind: 'contributor', userId: 'u1', key: 'contributor:u1:recent' };
  const az = { kind: 'contributor', userId: 'u1', key: 'contributor:u1:az' };
  const nodes = { profileContributor: {} };
  const context = install(profileSource, {
    profileContribOpen: 'u1',
    profileContribSort: 'recent',
    profilePageCache: { 'contributor:u1:recent': recent, 'contributor:u1:az': az },
    document: { getElementById(id) { return nodes[id] || null; } }
  }, ['profilePageVisible']);

  assert.equal(context.profilePageVisible(recent), true);
  context.profileContribSort = 'az';
  assert.equal(context.profilePageVisible(recent), false);
  assert.equal(context.profilePageVisible(az), true);
});

test('an a to b to a contributor ghost cannot become visible under a reincarnated key', () => {
  const oldA = { kind: 'contributor', userId: 'a', key: 'contributor:a:recent' };
  const newA = { kind: 'contributor', userId: 'a', key: 'contributor:a:recent' };
  const context = install(profileSource, {
    profileContribOpen: 'a',
    profileContribSort: 'recent',
    profilePageCache: { 'contributor:a:recent': newA },
    document: { getElementById(id) { return id === 'profileContributor' ? {} : null; } }
  }, ['profilePageVisible']);

  assert.equal(context.profilePageVisible(oldA), false);
  assert.equal(context.profilePageVisible(newA), true);
});

test('late a to b to a success and error cannot paint the reincarnated contributor', async () => {
  async function run(settleRequest) {
    let release;
    let reject;
    let paints = 0;
    const pending = new Promise((resolve, rejectRequest) => { release = resolve; reject = rejectRequest; });
    const oldA = {
      key: 'contributor:a:recent', kind: 'contributor', userId: 'a', mode: 'recent', pageSize: 40,
      rows: [], seen: {}, cursor: null, snapshot: null, total: 0, hasMore: false,
      phase: 'unloaded', error: null, generation: 0, request: 0, stale: false,
      announcement: '', lastAdded: [], lastGroup: null, retryReset: false
    };
    const context = install(profileSource, {
      profileContribOpen: 'a', profileContribSort: 'recent', profilePageRequestSeq: 0,
      profilePageCache: { 'contributor:a:recent': oldA },
      document: { getElementById(id) { return id === 'profileContributor' ? {} : null; } },
      profilePageFetch() { return pending; }, profileIngestRowReactions() {},
      profileRenderPageState() { paints++; }, profileRenderPager() { paints++; },
      profileAppendPageRows() {}, profilePageNoun: () => 'phrases'
    }, ['profileRowId', 'profileApplyPage', 'profilePageVisible', 'profileLoadPage']);

    context.profileLoadPage(oldA, true);
    assert.equal(paints, 1, 'the abandoned request may paint only its initial loading state');
    const newA = { ...oldA, generation: oldA.generation + 1, request: oldA.request + 1, phase: 'loading-first' };
    context.profilePageCache['contributor:a:recent'] = newA;
    settleRequest({ release, reject });
    await settle();
    assert.equal(paints, 1, 'the abandoned settlement cannot paint into the new cache object');
  }

  await run(({ release }) => release({ rows: [{ submission_id: 'late' }], total_count: 1, has_more: false, next_cursor: null }));
  await run(({ reject }) => reject(new Error('late failure')));
});

test('a removal invalidates the owner ranking even when that sort has not loaded the phrase', () => {
  const context = install(profileSource, {
    profilePageCache: {
      'new': { kind: 'new', rows: [{ submission_id: 's1', user_id: 'u1' }], phase: 'ready' },
      'contributor:u1:popular': { kind: 'contributor', userId: 'u1', mode: 'popular', rows: [], phase: 'ready', stale: false },
      'contributor:u2:popular': { kind: 'contributor', userId: 'u2', mode: 'popular', rows: [], phase: 'ready', stale: false }
    },
    profilePageVisible: () => false
  }, ['profileRowId', 'profileCachedReactionOwner', 'profileMarkReactionCachesStale']);

  context.profileMarkReactionCachesStale('heart', 's1');
  assert.equal(context.profilePageCache['contributor:u1:popular'].phase, 'stale');
  assert.equal(context.profilePageCache['contributor:u2:popular'].phase, 'ready');
});

test('successful publication mutations discard the transient leaderboard cache', () => {
  assert.match(functionSource(profileSource, 'profileSubmit'), /submissionSubmit[\s\S]*?\.then\(function \(\) \{\s*profileResetLeaderboardPages\(\)/);
  assert.match(functionSource(profileSource, 'profileWithdraw'), /submissionWithdraw[\s\S]*?\.then\(function \(\) \{\s*profileResetLeaderboardPages\(\)/);
});

test('the auth boundary notifies account-owned views only when the actor changes', () => {
  let transitions = 0;
  const context = install(authSource, {
    authUser: { id: 'account-a' }, authProfile: { username: 'old account' },
    profileAuthActorChanged(previousId, nextId) {
      transitions++;
      assert.equal(previousId, transitions === 1 ? 'account-a' : 'account-b');
      assert.equal(nextId, transitions === 1 ? 'account-b' : '');
    }
  }, ['authApplyUser']);

  assert.equal(context.authApplyUser({ id: 'account-a' }), false, 'a token refresh for the same actor stays quiet');
  assert.equal(transitions, 0);
  assert.equal(context.authApplyUser({ id: 'account-b' }), true);
  assert.equal(context.authProfile, null, 'the prior actor profile is discarded at the same boundary');
  assert.equal(context.authApplyUser(null), true);
  assert.equal(transitions, 2);
});

test('session bootstrap, cross-tab auth events, and local sign-out share the actor boundary', () => {
  const init = functionSource(authSource, 'initAuth');
  const signOut = functionSource(authSource, 'authSignOut');
  assert.match(init, /getSession\(\)[\s\S]*?authApplyUser\(session \? session\.user : null\)/);
  assert.match(init, /onAuthStateChange\([\s\S]*?authApplyUser\(session \? session\.user : null\)/);
  assert.match(signOut, /client\.auth\.signOut\(\)[\s\S]*?authApplyUser\(null\)/);
});

test('an actor transition discards leaderboard pages and repaints an open profile panel', () => {
  let resets = 0;
  let renders = 0;
  const context = install(profileSource, {
    profileMenuOpened: false,
    profileResetLeaderboardPages() { resets++; },
    renderProfilePanel() { renders++; }
  }, ['profileAuthActorChanged']);

  context.profileAuthActorChanged();
  assert.equal(resets, 1);
  assert.equal(renders, 0, 'a closed profile panel stays closed');
  context.profileMenuOpened = true;
  context.profileAuthActorChanged();
  assert.equal(resets, 2);
  assert.equal(renders, 1, 'an open panel is redrawn for the new actor or signed-out state');
});

test('a late page snapshot cannot overwrite a newer local reaction choice', () => {
  let reacted = 0;
  let unreacted = 0;
  const context = install(profileSource, {
    authUser: { id: 'u1' },
    profileReactionOverrides: { s1: { heart: { mine: true } } },
    profileReactionWrites: {}, profileReactionWriteGeneration: 0,
    profileContribReactions: {},
    profilePageCache: {},
    profilePatchCachedReaction() {},
    profileRedrawChipReactions() {},
    profileFlashReaction() {},
    profileMarkReactionCachesStale() {},
    phraseReact() { reacted++; return Promise.resolve(true); },
    phraseUnreact() { unreacted++; return Promise.resolve(true); },
    displayCalcNotification() {}
  }, ['profileRowId', 'profileIngestRowReactions', 'profileApplyLocalReaction', 'profileForgetReactionWrite', 'profileQueueReactionWrite', 'profileDrainReactionWrite', 'profileToggleReaction']);

  context.profileIngestRowReactions([{
    submission_id: 's1', heart_count: 2, heart_mine: false,
    like_count: 0, like_mine: false, laugh_count: 0, laugh_mine: false, ccru_count: 0, ccru_mine: false
  }]);
  assert.equal(context.profileContribReactions.s1.heart, 3);
  assert.equal(context.profileContribReactions.s1.mine.heart, true);
  context.profileToggleReaction('s1', 'heart');
  assert.equal(reacted, 0);
  assert.equal(unreacted, 1);
});

test('rapid add then remove serializes writes so final intent reaches the database last', async () => {
  let resolveAdd;
  let resolveRemove;
  let adds = 0;
  let removes = 0;
  const addPending = new Promise(resolve => { resolveAdd = resolve; });
  const removePending = new Promise(resolve => { resolveRemove = resolve; });
  const context = install(profileSource, {
    authUser: { id: 'u1' },
    profileReactionOverrides: {}, profileReactionWrites: {}, profileReactionWriteGeneration: 0,
    profileContribReactions: { s1: { heart: 0, like: 0, laugh: 0, ccru: 0, mine: { heart: false } } },
    profilePageCache: {}, profilePatchCachedReaction() {}, profileRedrawChipReactions() {},
    profileFlashReaction() {}, profileMarkReactionCachesStale() {}, displayCalcNotification() {},
    phraseReact() { adds++; return addPending; },
    phraseUnreact() { removes++; return removePending; }
  }, ['profileApplyLocalReaction', 'profileForgetReactionWrite', 'profileQueueReactionWrite', 'profileDrainReactionWrite', 'profileToggleReaction']);

  context.profileToggleReaction('s1', 'heart');
  context.profileToggleReaction('s1', 'heart');
  assert.equal(adds, 1);
  assert.equal(removes, 0, 'the remove cannot race the in-flight add');
  assert.equal(context.profileContribReactions.s1.mine.heart, false, 'the visible state follows the latest click immediately');

  resolveAdd(true);
  await settle();
  assert.equal(removes, 1, 'the final remove is issued only after the add settles');
  resolveRemove(true);
  await settle();
  assert.equal(context.profileReactionWrites.s1, undefined, 'a settled transport queue self-deletes');
});

test('a failed intermediate reaction write leaves the later intent and server truth aligned', async () => {
  let rejectAdd;
  let removes = 0;
  let notices = 0;
  const addPending = new Promise((resolve, reject) => { rejectAdd = reject; });
  const context = install(profileSource, {
    authUser: { id: 'u1' },
    profileReactionOverrides: {}, profileReactionWrites: {}, profileReactionWriteGeneration: 0,
    profileContribReactions: { s1: { heart: 0, like: 0, laugh: 0, ccru: 0, mine: { heart: false } } },
    profilePageCache: {}, profilePatchCachedReaction() {}, profileRedrawChipReactions() {},
    profileFlashReaction() {}, profileMarkReactionCachesStale() {},
    phraseReact() { return addPending; }, phraseUnreact() { removes++; return Promise.resolve(true); },
    displayCalcNotification() { notices++; }
  }, ['profileApplyLocalReaction', 'profileForgetReactionWrite', 'profileQueueReactionWrite', 'profileDrainReactionWrite', 'profileToggleReaction']);

  context.profileToggleReaction('s1', 'heart');
  context.profileToggleReaction('s1', 'heart');
  rejectAdd(new Error('add failed'));
  await settle();
  assert.equal(removes, 0, 'no delete is needed because the failed add left the server at final intent');
  assert.equal(notices, 0, 'an abandoned intermediate intent does not roll back or alarm the final choice');
  assert.equal(context.profileContribReactions.s1.mine.heart, false);
  assert.equal(context.profileReactionWrites.s1, undefined);
});

test('a detached write failure cannot roll back a newly opened panel generation', async () => {
  let rejectAdd;
  let notices = 0;
  const addPending = new Promise((resolve, reject) => { rejectAdd = reject; });
  const context = install(profileSource, {
    authUser: { id: 'u1' },
    profileReactionOverrides: {}, profileReactionWrites: {}, profileReactionWriteGeneration: 0,
    profileContribReactions: { s1: { heart: 0, like: 0, laugh: 0, ccru: 0, mine: { heart: false } } },
    profilePageCache: {}, profilePatchCachedReaction() {}, profileRedrawChipReactions() {},
    profileFlashReaction() {}, profileMarkReactionCachesStale() {},
    phraseReact() { return addPending; }, phraseUnreact() { return Promise.resolve(true); },
    displayCalcNotification() { notices++; }
  }, ['profileApplyLocalReaction', 'profileForgetReactionWrite', 'profileQueueReactionWrite', 'profileDrainReactionWrite', 'profileToggleReaction']);

  context.profileToggleReaction('s1', 'heart');
  context.profileReactionWriteGeneration++;
  context.profileReactionOverrides = {};
  context.profileContribReactions = { s1: { heart: 7, like: 0, laugh: 0, ccru: 0, mine: { heart: true } } };
  rejectAdd(new Error('late failure'));
  await settle();
  assert.equal(context.profileContribReactions.s1.heart, 7);
  assert.equal(context.profileContribReactions.s1.mine.heart, true);
  assert.equal(notices, 0);
});

test('one account reaction failure cannot repaint a different active account', async () => {
  let rejectAdd;
  let notices = 0;
  const addPending = new Promise((resolve, reject) => { rejectAdd = reject; });
  const context = install(profileSource, {
    authUser: { id: 'account-a' },
    profileReactionOverrides: {}, profileReactionWrites: {}, profileReactionWriteGeneration: 0,
    profileContribReactions: { s1: { heart: 0, like: 0, laugh: 0, ccru: 0, mine: { heart: false } } },
    profilePageCache: {}, profilePatchCachedReaction() {}, profileRedrawChipReactions() {},
    profileFlashReaction() {}, profileMarkReactionCachesStale() {},
    phraseReact() { return addPending; }, phraseUnreact() { return Promise.resolve(true); },
    displayCalcNotification() { notices++; }
  }, ['profileApplyLocalReaction', 'profileForgetReactionWrite', 'profileQueueReactionWrite', 'profileDrainReactionWrite', 'profileToggleReaction']);

  context.profileToggleReaction('s1', 'heart');
  context.authUser = { id: 'account-b' };
  context.profileContribReactions = { s1: { heart: 9, like: 0, laugh: 0, ccru: 0, mine: { heart: true } } };
  rejectAdd(new Error('account a failure'));
  await settle();
  assert.equal(context.profileContribReactions.s1.heart, 9);
  assert.equal(context.profileContribReactions.s1.mine.heart, true);
  assert.equal(notices, 0);
  assert.equal(context.profileReactionWrites.s1, undefined);
});

test('panel teardown cannot abandon a queued compensating reaction write', async () => {
  let resolveAdd;
  let resolveRemove;
  let removes = 0;
  let serverMine = false;
  const addPending = new Promise(resolve => { resolveAdd = resolve; }).then(() => { serverMine = true; });
  const removePending = new Promise(resolve => { resolveRemove = resolve; }).then(() => { serverMine = false; });
  const context = install(profileSource, {
    authUser: { id: 'u1' },
    profileReactionOverrides: {}, profileReactionWrites: {}, profileReactionWriteGeneration: 0,
    profileContribReactions: { s1: { heart: 0, like: 0, laugh: 0, ccru: 0, mine: { heart: false } } },
    profilePageCache: {}, profilePatchCachedReaction() {}, profileRedrawChipReactions() {},
    profileFlashReaction() {}, profileMarkReactionCachesStale() {}, displayCalcNotification() {},
    phraseReact() { return addPending; },
    phraseUnreact() { removes++; return removePending; }
  }, ['profileApplyLocalReaction', 'profileForgetReactionWrite', 'profileQueueReactionWrite', 'profileDrainReactionWrite', 'profileToggleReaction']);

  context.profileToggleReaction('s1', 'heart');
  context.profileToggleReaction('s1', 'heart');
  context.profileReactionWriteGeneration++;
  context.profileReactionOverrides = {};
  context.profileContribReactions = {};
  resolveAdd(true);
  await settle();
  assert.equal(removes, 1, 'the queued remove still launches after the old panel generation closes');
  resolveRemove(true);
  await settle();
  assert.equal(serverMine, false);
  assert.equal(context.profileReactionWrites.s1, undefined);
});

test('sort and refresh rerenders restore the focused control by stable id', () => {
  const active = { id: 'profileContribSort-recent' };
  let focused = false;
  const replacement = { focus() { focused = true; } };
  const host = { contains(node) { return node === active; } };
  const context = install(profileSource, {
    document: {
      activeElement: active,
      getElementById(id) { return id === active.id ? replacement : null; }
    }
  }, ['profileFocusedDescendantId', 'profileRestoreFocusId']);

  const token = context.profileFocusedDescendantId(host);
  assert.equal(token, active.id);
  context.profileRestoreFocusId(token);
  assert.equal(focused, true);
  assert.match(functionSource(profileSource, 'profileSortToggleHtml'), /id="profileContribSort-/);
  assert.match(functionSource(profileSource, 'profileSortOptionHtml'), /id="profileContribSort-/);
  assert.match(functionSource(profileSource, 'profileRenderPageState'), /profileRestoreFocusId\(focusId\)/);
  assert.match(functionSource(profileSource, 'profileLoadPage'), /refreshing[\s\S]*?profileRenderPager\(state\)/);
});

test('refresh replaces the stale page instead of appending fresh rows beneath it', async () => {
  let release;
  let fullRenders = 0;
  let appends = 0;
  const pending = new Promise(resolve => { release = resolve; });
  const state = {
    key: 'reaction:heart:top', kind: 'reaction', reaction: 'heart', mode: 'top', pageSize: 40,
    rows: [{ submission_id: 'old' }], seen: { old: true }, cursor: { v: 1 }, snapshot: 'old-snapshot',
    total: 1, hasMore: true, phase: 'stale', error: null, generation: 0, request: 0,
    stale: true, scrollTop: 5, announcement: '', lastAdded: [], lastGroup: null, retryReset: false
  };
  const scrollerId = 'profilePageScroll-reaction-heart-top';
  const context = install(profileSource, {
    profilePageRequestSeq: 0, profilePageCache: { 'reaction:heart:top': state }, profileActivePageKey: null,
    document: { getElementById(id) { return id === scrollerId ? { scrollTop: 77 } : null; } },
    profilePageFetch() { return pending; }, profilePageVisible: () => true,
    profileIngestRowReactions() {}, profileRenderPager() {},
    profileRenderPageState() { fullRenders++; }, profileAppendPageRows() { appends++; },
    profilePageNoun: () => 'phrases'
  }, ['profileRowId', 'profileApplyPage', 'profilePageDomKey', 'profileRememberStateScroll', 'profileLoadPage', 'profileLoadMoreKey']);

  context.profileLoadMoreKey(state.key, null);
  assert.equal(state.scrollTop, 77);
  release({ rows: [{ submission_id: 'fresh' }], total_count: 1, has_more: false, next_cursor: null, snapshot_at: 'fresh-snapshot' });
  await settle();
  assert.deepEqual(Array.from(state.rows, row => row.submission_id), ['fresh']);
  assert.equal(appends, 0);
  assert.equal(fullRenders, 1);
});

test('continuation inserts freshly parsed detached rows without moveBefore', () => {
  const inserted = [];
  let moveCalls = 0;
  const holder = {
    nodes: [],
    set innerHTML(value) {
      assert.equal(value, '<row-a><row-b>');
      this.nodes = [{ id: 'a', parentNode: this }, { id: 'b', parentNode: this }];
    },
    get firstChild() { return this.nodes[0] || null; }
  };
  const list = {
    moveBefore() {
      moveCalls++;
      throw new Error('detached nodes cannot moveBefore into a connected parent');
    },
    insertBefore(node, before) {
      assert.equal(before, null);
      holder.nodes.shift();
      node.parentNode = this;
      inserted.push(node.id);
    }
  };
  const context = install(profileSource, {
    document: {
      createElement() { return holder; },
      getElementById(id) { return id === 'profilePageList-new' ? list : null; }
    },
    profilePageDomKey: () => 'new',
    profilePageRowsHtml: () => '<row-a><row-b>'
  }, ['profileAppendPageRows']);

  context.profileAppendPageRows({ key: 'new' }, [{ id: 'a' }, { id: 'b' }]);
  assert.equal(moveCalls, 0, 'new detached rows never enter the state-preserving move path');
  assert.deepEqual(inserted, ['a', 'b']);
});

test('a continuation render failure reconciles loaded state instead of claiming the request failed', async () => {
  let fullRenders = 0;
  let pagerRenders = 0;
  const state = {
    key: 'new', kind: 'new', pageSize: 40,
    rows: [{ submission_id: 'first' }], seen: { first: true }, cursor: { v: 1 }, snapshot: 't1',
    total: 3, hasMore: true, phase: 'ready', error: null, generation: 0, request: 0,
    stale: false, scrollTop: 0, announcement: '', lastAdded: [], lastGroup: null, retryReset: false
  };
  const context = install(profileSource, {
    profilePageRequestSeq: 0,
    profilePageFetch() {
      return Promise.resolve({
        rows: [{ submission_id: 'second' }], total_count: 3,
        next_cursor: { v: 1, after: 'second' }, has_more: true, snapshot_at: 't1'
      });
    },
    profilePageVisible: () => true,
    profileIngestRowReactions() {},
    profileAppendPageRows() { throw new Error('incremental dom append failed'); },
    profileRenderPageState() { fullRenders++; },
    profileRenderPager() { pagerRenders++; },
    profilePageNoun: () => 'phrases'
  }, ['profileRowId', 'profileApplyPage', 'profileLoadPage']);

  context.profileLoadPage(state, false);
  await settle();
  assert.deepEqual(Array.from(state.rows, row => row.submission_id), ['first', 'second']);
  assert.equal(state.phase, 'ready');
  assert.equal(state.error, null);
  assert.equal(fullRenders, 1, 'the complete loaded state repairs the interrupted incremental render');
  assert.equal(pagerRenders, 1, 'only the loading state paints the pager incrementally');
});

test('leaderboard continuation does not resurrect lists or reaction controls', () => {
  assert.doesNotMatch(profileSource, /leaderboardPhrases\(userId,\s*2000\)/);
  assert.doesNotMatch(functionSource(profileSource, 'profileRedrawChipReactions'), /outerHTML/);
  assert.match(functionSource(profileSource, 'profileAppendPageRows'), /insertBefore/);
  assert.doesNotMatch(functionSource(profileSource, 'profileAppendPageRows'), /\.moveBefore\(/);
  assert.match(profileSource, /role="status" aria-live="polite"/);
  assert.match(profileSource, /aria-disabled=/);
  assert.match(profileSource, /aria-pressed=/);
});

test('reaction reconciliation patches the focused button instead of replacing it', () => {
  class FakeNode {
    constructor(className = '') { this.className = className; this.children = []; this.parentNode = null; this.attributes = {}; this.textContent = ''; }
    appendChild(node) { node.parentNode = this; this.children.push(node); return node; }
    insertBefore(node, before) {
      node.parentNode = this;
      const at = before ? this.children.indexOf(before) : -1;
      if (at < 0) this.children.push(node); else this.children.splice(at, 0, node);
      return node;
    }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    querySelector(selector) {
      const cls = selector.startsWith('.') ? selector.slice(1) : null;
      for (const child of this.children) {
        if (cls && child.className.split(/\s+/).includes(cls)) return child;
        const nested = child.querySelector(selector);
        if (nested) return nested;
      }
      return null;
    }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const at = this.parentNode.children.indexOf(this);
      return this.parentNode.children[at + 1] || null;
    }
  }

  const wrap = new FakeNode('profileChipReact');
  const buttons = {};
  for (const type of ['like', 'heart', 'laugh', 'ccru']) {
    const button = new FakeNode(`profileReactBtn ${type}`);
    buttons[`profileReactBtn-s1-${type}`] = button;
    wrap.appendChild(button);
  }
  const focused = buttons['profileReactBtn-s1-heart'];
  const context = install(profileSource, {
    profileContribReactions: { s1: { heart: 2, like: 0, laugh: 0, ccru: 0, mine: { heart: true } } },
    REACTION_ORDER: ['like', 'heart', 'laugh', 'ccru'],
    REACTION_KINDS: {
      heart: { cls: 'heart' }, like: { cls: 'like' }, laugh: { cls: 'laugh' }, ccru: { cls: 'ccru' }
    },
    REACTION_TOOLTIP: { heart: 'Love', like: 'News', laugh: 'Funny', ccru: 'CCRU' },
    document: {
      createElement: () => new FakeNode(),
      getElementById(id) { return id === 'profileReact-s1' ? wrap : buttons[id] || null; }
    }
  }, ['profileRedrawChipReactions']);

  context.profileRedrawChipReactions('s1');
  assert.equal(buttons['profileReactBtn-s1-heart'], focused);
  assert.equal(focused.attributes['aria-pressed'], 'true');
  assert.match(focused.className, /profileReactMine/);
  assert.equal(focused.querySelector('.profileReactCount').textContent, '2');
});

test('touched controls have visible focus and coarse-pointer target sizing', () => {
  assert.match(css, /\.profileMiniBtn:focus-visible/);
  assert.match(css, /\.profileRankModes4Opt:focus-visible/);
  assert.match(css, /\.profileSortChip:focus-visible/);
  assert.match(css, /\.profilePageMore:focus-visible/);
  assert.match(css, /@media \(pointer: coarse\)[\s\S]*?min-height:\s*44px/);
});

test('changed browser assets are served under their content hashes', () => {
  const authPages = ['index.html', 'admin.html', 'forgot-password.html', 'login.html', 'profile.html', 'register.html', 'reset-password.html'];
  const consumersByFile = {
    'calc/profile-tab.js': ['index.html'],
    'auth/profile-features.js': ['index.html', 'profile.html'],
    'auth/auth.js': authPages,
    'auth/auth.css': authPages
  };
  for (const [file, consumers] of Object.entries(consumersByFile)) {
    const key = crypto.createHash('sha256').update(read(file)).digest('hex').slice(0, 16);
    for (const consumer of consumers) {
      assert.match(read(consumer), new RegExp(`${file.replace(/[./-]/g, '\\$&')}\\?v=${key}(?:"|&)`), `${consumer} serves ${file} under its content hash`);
    }
  }
});
