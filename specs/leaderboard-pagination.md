# spec: complete leaderboard pagination

status: accepted
implementation status: production database migration and client integration are
present; owner-observed live continuation defect repaired and verified locally;
deployed-browser recheck pending

> **continuity role:** proposed transition
> **requested by:** colette
> **created:** 2026-11-30
> **grounded against:** `22aa41759de83c05615f427b6cf85c59d4d33381`
> **accepted:** 2026-12-01 by colette after reviewing the sorting bench and
> saying “all looks right! let's begin”; accepted draft sha256
> `7377beb63ca4e30abfd683dbe054ada230a564b375316987e21dd2b6e99f0751`
> **authority:** colette explicitly requested this planning pass after agreeing
> that pagination must be server-owned. this accepted specification authorizes
> its bounded local implementation. it does not authorize migration
> application, commit, push, deployment, publication, production inspection,
> or sibling-repository reconciliation.
> **product review:** colette accepted the owner decisions below; netvoid has
> not separately reviewed this revision
> **subsequent production authority:** on 2026-12-01 colette chose to apply the
> reviewed function migration through the supabase sql editor, verified its
> live catalog and runtime behavior, and recorded its exact timestamp in the
> migration ledger. this did not authorize commit, push, client deployment,
> publication, or sibling-repository propagation.
> **subsequent integration authority:** after the repaired candidate passed its
> final independent gate on 2026-12-01, colette explicitly authorized the local
> `feat/leaderboard-pagination` commit. push, client deployment, publication,
> and sibling-repository propagation remain unauthorized.
> **subsequent repository state:** local `master`, `feat/leaderboard-pagination`,
> and `origin/master` now meet at merge commit
> `5d70fe7fc67033ab845d7c8bf9e00b28087d59ee`. this records the observed git
> state without inferring which release mechanism served the browser assets.

the leaderboard currently owns more published phrases than several of its
views can disclose. the aggregate contributor ranking counts the complete
database, but the opened contributor list is truncated by postgrest at 1,000
rows, the top contributor ranking stops at 25 people, the new feed stops at 40
phrases, and each reaction view stops at 40 phrases. the browser then sorts a
contributor's truncated slice as if it were the whole corpus. once a person has
published more than the response ceiling, labels such as popular, loved, or
value no longer mean what they say.

this transition makes every leaderboard view traversable in bounded pages and
moves every order that ranges over a contributor's complete publication set to
the database. older phrases remain published, discoverable, and voteable. the
surface uses an explicit load-more control rather than an infinite scroll, so
the reader chooses when the archive grows and retains a stable place in it.

## owner view

- change: let every leaderboard list keep going, without asking the
  browser to swallow or rank the entire database at once.
- before: contributor counts are complete but the lists behind them are
  capped; new and reaction feeds silently stop; contributor sort/filter chips
  rank only the returned slice; older phrases may exist yet have no reachable
  voting surface.
- after: contributor ranking, new, trending, loved, funny, ccru, and every
  opened contributor order expose an explicit continuation; ordering is
  calculated over the complete eligible server result; appended rows remain
  interactive without resetting the reader's place.
- authority: this accepted spec owns the bounded local transition. publication,
  withdrawal, reaction meanings, nomination quorum,
  moderation, saved calculator history, signed-in visibility, and every live
  action remain governed elsewhere.

## context

the aggregate leaderboard already counts the complete publication corpus, but
the bodies behind those counts are fixed first responses. the resulting cliff
is now visible at ordinary community scale: contributors have more than 1,000
published phrases, while the browser ranks only the subset that postgrest
returned. pagination must therefore repair both retrieval and semantic order.

## observed baseline

| surface | current request | effective ceiling | consequence |
|---|---:|---:|---|
| contributor ranking | `leaderboard_top(25)` | 25, function hard-cap 200 | contributors after the first 25 are unreachable |
| new | `newest_phrases(40)` | 40, function hard-cap 100 | older zero-reaction phrases have no general discovery path |
| trending / loved / funny / ccru | `phrases_by_reaction(..., 40)` | 40, function hard-cap 100 | each reaction archive silently ends |
| opened contributor | direct select with `.limit(2000)` | postgrest returns at most 1,000 | the visible phrase total and every browser-side order may be false |

the ranking totals prove that rows beyond these views still exist. this is a
retrieval and ordering defect, not evidence that older publications were
deleted.

## accepted product decisions

the following recommendations were accepted with the reviewed draft.

1. every leaderboard list receives server-side continuation: contributor
   ranking, new, all four reaction tabs, and an opened contributor in every
   current sort/filter mode.
2. phrase pages contain 40 rows; contributor-ranking pages contain 25. each
   endpoint may clamp a caller request to 1–100 without changing the visible
   defaults.
3. the visible control says **load 40 more** and the nearby count says, for
   example, **showing 80 of 2,444 phrases**. this is explicit pagination, not
   scroll-triggered loading.
4. loaded pages remain in memory while the profile panel stays open. returning
   to a tab restores its loaded rows and scroll position. closing the panel,
   signing out, changing account, or explicitly refreshing discards that
   transient cache.
5. changing an order resets only that view to its first page. it never
   client-sorts a partially loaded result.
6. a reaction updates the visible row in place. it does not reorder the rows,
   throw away loaded pages, or move focus. additions newer than the page
   snapshot do not affect its continuation; removing a reaction that belongs
   to the snapshot marks only affected ranking caches stale and requires an
   explicit refresh before they continue.
7. current control labels, tab meanings, reaction meanings, and the shared
   reaction-tab order selector remain unchanged except for the added page
   status and continuation control.

## scope

in:

- one additive migration containing versioned page functions and any index
  proven necessary by query-plan evidence;
- server-owned ordering for all current leaderboard and contributor modes;
- deterministic continuation with a database-issued cursor and first-page
  snapshot time;
- an independent in-memory page state for each view, mode, and open
  contributor;
- explicit load-more, loading, retry, completion, and visible-count states;
- append-only dom reconciliation for later pages and in-place reaction updates;
- focused sql-contract, client-state, browser, accessibility, race, and full
  regression proof;
- additive migration-first rollout and a documented rollback boundary.

out:

- changing phrase publication, withdrawal, nomination, moderation, reaction,
  notification, or saved-history semantics;
- deleting, archiving, capping, or auto-expiring old phrases;
- making public profiles or leaderboards available to signed-out visitors;
- changing the project-wide postgrest response ceiling;
- infinite scroll, list virtualization, live subscriptions, or live reordering;
- a search redesign or new leaderboard taxonomy;
- speculative indexes without an explained query plan;
- production migration application, deployment, or sibling-repository work.

## change shape

| dimension | changed? | source of truth | required proof |
|---|---:|---|---|
| user-visible behavior | yes | this spec's paging and state contract | browser fixtures and owner review across every view |
| persisted state or schema | yes | one append-only function migration; no table-row rewrite | sql source checks plus isolated postgres/supabase transaction fixtures |
| external or provider-visible behavior | yes | authenticated supabase rpc boundary | exact grants, arguments, return shape, and failure checks |
| identifiers, secrets, or privacy | bounded | existing user, submission, and public-profile identifiers only | field inventory proves no email, secret, private history, or new identifier is returned |
| lifecycle or terminal states | yes | idle/loading/ready/retry/complete view state below | deterministic state-transition and stale-response tests |
| setup, operation, or recovery | yes | additive migration-first release sequence | forward and rollback rehearsal without dropping old functions |
| normative contract or decision | yes | this spec after explicit owner approval | accepted fingerprint and reconciled implementation evidence |
| cross-repository dependency | no | `gematro-hyperdope` only | changed-file inventory; propagation remains separate work |

## implementation contract

### invariant 1: every visible total has a traversable body

no leaderboard surface may present a complete-sounding count while silently
withholding rows after a fixed first response. the following views must expose
continuation until the server says no rows remain:

- contributor ranking;
- new, ordered through the complete publication archive;
- trending, loved, funny, and ccru in recent, a–z, low-to-high value, and top
  modes;
- an opened contributor in recent, oldest, value ascending, value descending,
  a–z, z–a, cypher, popular, loved, trending news, funny, and ccru modes.

reaction tabs contain only phrases carrying that reaction. they do not replace
new as the discovery route for zero-reaction phrases. a phrase with no reaction
must still be reachable by continuing through new or its contributor's list.

### invariant 2: the server owns set membership and order

the browser may render and cache a page; it must not decide what belongs in the
next page or sort a partial corpus as if complete. the migration adds four new
authenticated functions while retaining the existing functions for rollback:

| proposed function | complete set and modes |
|---|---|
| `leaderboard_top_page` | contributors by submission count descending, then latest eligible publication, then user id |
| `newest_phrases_page` | every eligible submission by publication time descending, then submission id |
| `phrases_by_reaction_page` | one whitelisted reaction in `recent`, `az`, `value`, or `top` order |
| `contributor_phrases_page` | one contributor in each existing contributor order named above |

each function returns a page envelope with:

- `rows`, containing only fields already needed by the corresponding surface
  plus the four reaction counts and viewer-held reaction booleans where phrase
  rows are interactive; rows also carry an authoritative global rank wherever
  the ui displays rank or podium position;
- `total_count`, calculated over the same eligibility and filter as the rows;
- `next_cursor`, issued by the database or `null` at the end;
- `has_more`, derived by fetching one row beyond the requested page size; and
- `snapshot_at`, established by the first request and echoed by every
  continuation.

the exact sql representation may be a typed table result with repeated page
metadata or one validated json envelope. whichever representation is chosen
must be documented and tested as a single contract; the client must not stitch
totals, counts, and page rows from semantically different queries.

the page size is clamped to 1–100. reaction type and mode are strict
allowlists. an unknown mode, malformed cursor, cursor version mismatch, or a
cursor reused against a different view, reaction, mode, or contributor is a
server error rather than a silent fallback.

### invariant 3: continuation is deterministic and honest about mutation

offset-only pagination is not accepted. every order has an explicit, unique
tie-breaker ending in submission id or user id. the initial request establishes
`snapshot_at`; later pages exclude submissions and reaction additions newer
than that boundary so new activity cannot shift already-unread rows downward.

the cursor is a versioned continuation token whose query identity includes the
active view, order, reaction type when present, contributor when present, and
snapshot. the client treats it as opaque and returns it unchanged. it contains
no secret and never becomes sql text.

publication-order and contributor-count views must be gap-free and duplicate-
free within that snapshot. reaction rankings are mutable: removing a reaction
that predates the snapshot cannot be reconstructed from the current table.
the client therefore deduplicates appended submission ids, never reorders an
already rendered page, and labels explicit refresh as the way to obtain a new
ranking snapshot. this bounded current-state behavior is recorded rather than
pretending that keyset pagination creates historical reaction rows.

the database ordering contract is:

- new: `created_at desc, submission_id desc`;
- contributor ranking: `submission_count desc, last_submission desc,
  user_id`;
- reaction recent: `last_reacted_at desc, submission_id`;
- reaction top: `reaction_count desc, last_reacted_at desc, submission_id`;
- alphabetical: normalized phrase plus submission id, with direction explicit;
- value: non-null values in requested direction, nulls last in both directions,
  then normalized phrase and submission id;
- cypher: normalized cypher, value with nulls last, normalized phrase, and
  submission id;
- contributor reaction/popular modes: selected or combined count descending,
  normalized phrase, and submission id;
- contributor recent/oldest: publication time in the requested direction,
  then submission id in the same direction.

text normalization is `lower(btrim(text)) collate "C"`, followed by the named
terminal id. this deliberately chooses deterministic lexical ordering rather
than the browser's current locale-dependent, natural-number comparison.
normalization is owned by postgres and tested against mixed case, digits,
punctuation, null value, and tied values. the database order is the contract
and is used consistently on every page.

`total_count` always means the complete eligible server set, never the loaded
row count: contributors with at least one eligible publication for ranking,
all eligible publications for new and contributor detail, and phrases with at
least one selected reaction for a reaction tab.

### invariant 4: each view is a small state machine

the client keeps state keyed by view and order, with contributor id included
for an opened contributor:

```text
view + mode + target -> rows, seen ids, cursor, snapshot, total,
                        has more, phase, error, request generation, stale
```

allowed transitions are:

```text
unloaded -> loading first -> ready | empty | retry
ready -> loading more -> ready | complete | retry
retry -> loading same page -> ready | complete | retry
ready | complete -> stale -> refreshing -> ready | retry
view/mode/target reset -> loading first
auth or panel teardown -> unloaded
```

one request may be in flight per key. repeated activation while loading makes
no second request. every request captures its key and generation; a response
from a previous tab, mode, contributor, logout state, or refresh generation is
discarded before it can touch state or the dom. an error preserves all rows,
cursor, scroll, and reactions already shown and offers a retry for the same
continuation.

switching among tabs restores the cached state for that exact key. the current
shared reaction-tab mode remains shared; caches may exist for multiple
view/mode pairs, but only the active pair is rendered.

### invariant 5: loading more appends; it does not reincarnate the list

initial rendering may create the view shell and first page. a continuation:

- appends only unseen rows to the existing list;
- does not replace the list with `innerHTML`, redraw prior rows, reset scroll,
  close an opened contributor, or recreate active controls;
- keeps keyboard focus on the load-more control;
- changes that same control to an in-place loading state while the request is
  pending;
- announces one concise result such as “40 more phrases loaded; showing 80 of
  2,444” through one polite status region;
- does not put `aria-live` on the list or announce every added row; and
- at completion, retains a focusable native button labelled “all 2,444
  phrases shown” with `aria-disabled="true"` and inert activation, rather than
  making focus vanish with a removed or natively disabled control.

server-provided rank, not the page-local loop index, owns rank numbers and
podium styling. contributor cypher/value group headings also carry across a
page boundary: the first row of a continuation does not repeat the heading
already ending the preceding page.

the visible count, load control, retry, and completion text are adjacent to the
list they govern. native buttons retain visible focus at 200 percent zoom and
at a 320-css-pixel viewport; controls wrap without document-wide horizontal
overflow. loading state is visible and programmatically exposed without an
animated or repetitive announcement storm.

because view and order controls now select the query identity, their existing
button renderers add `aria-pressed` and a visible `:focus-visible` treatment.
this is a local semantic correction for controls directly touched by the page
state, not authority to absorb unrelated profile accessibility work.

### invariant 6: reaction changes preserve the reading place

the page result includes all four reaction counts and the viewer's four held
states so the client does not issue a second count request for every appended
page. toggling a reaction continues to use the existing mutation function and
patches only that row optimistically. writes for one row and reaction type are
serialized to the viewer's latest intent; a refusal rolls that row back only
while the same actor and render generation still own it.

success does not refetch the page, reorder rows, or reset focus. adding a
reaction creates a row newer than `snapshot_at`, so it is intentionally absent
from the current snapshot's ranking calculation and continuation remains
valid. removing a reaction that existed at or before the snapshot is not
reconstructible from the current schema. that removal marks these cached
queries stale:

- the matching global reaction view in every mode;
- contributor popular; and
- the matching contributor reaction order.

new, contributor recent/oldest, a–z/z–a, value, and cypher remain valid because
reaction state is not an ordering or membership key there. a stale active view
keeps its rows and patched counts but changes its continuation control to
**refresh ranking to continue**. failure restores the row's prior count and
held state and preserves focus. refresh obtains a new server snapshot and may
then show the phrase in a different rank.

concurrent deletion by another member remains an honest limitation of the live
table: later pages may contract around it. appended ids are deduplicated and a
manual refresh reconciles the set; exact historical traversal would require a
separate reaction event log or persisted ranking snapshot.

### invariant 7: the rpc boundary remains least-privileged

all four functions are `security definer`, use `set search_path = ''`, fully
qualify every relation and function, validate every enum-like argument, and
return only existing public-profile display fields plus published phrase and
reaction data. they return no email, private profile field, saved history,
moderation row, or auth metadata.

execute is revoked from `public` and `anon` and granted only to
`authenticated`. direct table grants and rls policies do not widen. target
contributors are resolved through the same public-profile boundary used by the
current leaderboard. cursors are data, never dynamic sql, and malformed values
fail closed.

query plans are recorded for the largest seeded modes before adding indexes.
existing indexes already cover publication time, contributor id, submission
reaction lookup, and reaction/time in part. a composite index may be added in
the same migration only when an `explain (analyze, buffers)` fixture shows a
material need and the spec evidence records its write/storage tradeoff.

## expected files

- `supabase/migrations/<timestamp>_leaderboard_pagination.sql`
- `auth/profile-features.js`
- `calc/profile-tab.js`
- `auth/auth.css` or `calc/styles.css`, limited to the existing leaderboard
  ownership boundary established by inspection
- `tests/leaderboard-pagination.test.js`
- this specification and its implementation-evidence update

an implementation may adjust this inventory when repository inspection proves
a different owning file, but it must explain the delta before expanding scope.

## implementation sequence

### phase 1: freeze the contract in tests

- add failing source-contract tests for function names, grants, pinned search
  path, page-size clamp, allowlists, cursor validation, deterministic terminal
  keys, and retention of old functions;
- add client-state fixtures with more than 2,000 submissions, tied timestamps,
  tied values, null values, mixed-case phrases, and reaction ties;
- prove current first-page rendering remains recognizable before changing it.

exit: the tests fail for the absent page contract rather than for an unrelated
fixture defect.

### phase 2: add the server pages

- add the four functions in one append-only migration;
- make first and continuation pages return the same envelope;
- fold reaction counts and viewer-held states into phrase page rows;
- record query plans and add only justified indexes;
- exercise all functions inside a rollback-only local postgres/supabase
  fixture, including malformed cursors and unauthorized roles.

exit: every mode traverses a seeded corpus without a duplicate or omission in
quiescent state, and the old functions still execute unchanged.

### phase 3: introduce page state without changing the surface language

- add one client adapter per page function;
- replace one-shot render promises with keyed state and generation guards;
- render the first page through the new state path;
- append subsequent pages without reconstructing prior rows;
- reset on sort changes and restore on tab changes as specified.

exit: all views traverse their full fixture, stale responses cannot paint the
wrong surface, and a failed continuation is retryable without losing rows.

### phase 4: finish interaction and accessibility

- add visible counts, load-more, loading, retry, completion, and the single
  polite status region;
- retain focus and scroll through success, failure, completion, sort change,
  contributor switching, and reaction toggles;
- verify desktop, 320-css-pixel, 200-percent zoom, keyboard-only, and reduced-
  motion behavior in a real browser.

exit: the owner can reach and react to a phrase beyond row 2,000 without a
console, a csv detour, a lost place, or ambiguous completion copy.

### phase 5: reconcile and prepare release

- run focused tests, `bash scripts/test-local.sh full`, and `git diff --check`;
- independently review the realized diff against this spec and the exact
  migration;
- update this document with observed test evidence and remaining unverified
  production boundaries;
- prepare migration-first release instructions without executing them.

exit: local implementation is reviewable and rollback-safe. production
migration, push, and deployment remain separately authorized actions.

## acceptance matrix

| scenario | required result |
|---|---|
| 2,444-phrase contributor, recent | first 40 load promptly; continuation reaches the oldest row; total remains 2,444 |
| same contributor, loved | order is computed across all 2,444, not the first 1,000; ties are deterministic |
| same contributor, value descending | null values remain last; no row duplicates or vanishes at page boundaries |
| new with more than 100 rows | every publication can be reached, including zero-reaction phrases |
| reaction tab with more than 100 rows | all qualifying phrases are reachable in each of four modes |
| contributor ranking with more than 25 people | later contributors are reachable and ranks continue globally |
| switch away after three pages, then return | rows and reading position are restored for the session |
| change order | only the active view resets; first page reflects the complete server order |
| double-activate load more | one request, one append, no duplicate rows |
| switch tab during a slow continuation | stale response changes neither active state nor active dom |
| continuation failure | existing rows, cursor, scroll, reactions, and focus remain; retry requests the same page |
| react on a loaded row | only that row changes; loaded pages and focus remain intact |
| final page | truthful total and completion state; no live but useless load request |
| malformed or cross-view cursor | server refusal with no data leakage and a recoverable first-page reset |
| signed-out caller | no execute access and no public leaderboard data returned |

## migration, release, and rollback

the safe order is additive:

1. apply the new function migration;
2. verify authenticated first and continuation calls against the deployed
   schema;
3. deploy the client that calls the new functions;
4. retain the old functions through the rollback window;
5. retire old functions, if desired, only in a later separately reviewed
   migration after every deployed client has moved.

client rollback simply restores the previous javascript while the additive
functions remain dormant. migration rollback drops only the four new page
functions and any indexes introduced by that migration; it never deletes or
rewrites phrase, profile, or reaction rows. do not drop the old functions in
the same release, because that would turn a client rollback into a database
incident.

## risks and unknowns

- reaction rankings cannot be a perfect historical snapshot because removing
  a pre-snapshot reaction deletes the row rather than leaving an event log.
  deterministic cursors, deduplication, and explicit refresh bound this; this
  slice does not invent reaction history.
- published phrases are also physically withdrawable. a row deleted after a
  page snapshot cannot be reconstructed from `created_at <= snapshot_at`, so
  exact historical traversal across a concurrent withdrawal is not promised.
  the client deduplicates, invalidates its own publication caches after a
  successful publish or withdrawal, and uses explicit refresh for live-state
  reconciliation; a true historical archive would require tombstones or an
  event log outside this slice.
- a count window and several aggregate orders may be more expensive than the
  present first-page functions. query-plan evidence, not intuition, decides
  whether indexes or a later aggregate table are warranted.
- postgres text collation may differ from browser `localeCompare`. the new
  database order becomes the contract and must be shown consistently rather
  than approximated client-side.
- caching several 40-row pages consumes browser memory, but remains bounded by
  what the member explicitly loads and is discarded at panel/auth teardown.
- preserving old functions during rollout creates temporary duplication at the
  rpc boundary. comments and follow-up cleanup must make the compatibility
  window legible without treating immediate deletion as part of this slice.

## accepted owner decisions

### continuation surface

- accepted: explicit **load 40 more** rather than numbered pages or
  infinite scroll.
- page sizes: 40 phrases and 25 contributors.

### session restoration

- accepted: restore loaded pages and scroll per view/mode only while the
  leaders panel and current account session remain open.

### live reaction boundary

- accepted: keep visible ordering stable after a reaction; additions
  remain outside the current snapshot, while removal of a pre-snapshot
  reaction requires refresh before an affected ranking can continue.

### release compatibility

- accepted: additive migration first, with old functions retained for a
  later cleanup decision.

### deterministic text order

- accepted: use `lower(btrim(text)) collate "C"` lexical order in place
  of browser-locale natural-number ordering for server-ranked text.

## implementation reconciliation — 2026-12-01

the accepted contract now has a bounded local implementation and an
owner-executed production database gate. this section separates locally
observed evidence from dashboard results supplied by colette; neither category
authorizes the pending client release.

### realized files and behavior

- `supabase/migrations/20261201000000_leaderboard_pagination.sql` adds the four
  page functions as json-envelope, keyset, snapshot-bound, authenticated-only
  rpcs. the earlier functions remain untouched for rollback. no index was
  added without query-plan evidence.
- `auth/profile-features.js` adds one opaque-cursor adapter per new rpc and
  retains the earlier adapters as dormant rollback surface.
- `calc/profile-tab.js` replaces the 2,000-row contributor fetch and partial
  browser sorting with keyed page state. continuations append unseen rows;
  refresh replaces the stale page; exact cache-object and generation guards
  reject late success and late failure responses, including contributor
  a-to-b-to-a reuse of the same query key.
- freshly parsed continuation rows use ordinary `insertBefore` transfer from a
  detached parser holder. state-preserving `moveBefore` is reserved for nodes
  that already share a compatible connected root; it is not valid for this
  detached-to-connected insertion.
- page rows carry all four reaction counts and viewer-held booleans. local
  reactions patch the existing focused button rather than replacing its dom
  node. a per-member overlay prevents an older page snapshot from reversing a
  newer local choice, and serialized desired-state writes make the final click
  the final database operation even when the panel closes mid-sequence.
- successful publication and withdrawal discard transient leaderboard caches.
  stale ranking refresh preserves old rows, scroll, and the focused pager while
  pending, then performs one full keyed reconciliation on success.
- `auth/auth.js` now routes initial-session restoration, cross-tab auth events,
  and local sign-out through one actor boundary. an actor-id change clears the
  prior profile, invalidates every leaderboard generation, and redraws an open
  profile panel into the new actor or signed-out state; same-actor token refresh
  events remain quiet.
- `auth/auth.css` adds pager, focus-visible, and coarse-pointer target rules.
  every html consumer received the current content hash for each changed asset,
  including all seven pages that serve `auth/auth.js`.
- `tests/leaderboard-pagination.test.js` exercises page-envelope source
  contracts, cursor refusals, adapter arguments, deduplication, one-request
  guards, contributor sort and a-to-b-to-a races, late reaction snapshots,
  serialized and failed reaction writes, local and broadcast account
  transitions, panel teardown, refresh replacement, focus restoration,
  in-place reaction dom identity, target sizing, and served content hashes.
  `tests/saved-history-order.test.js` now
  derives the profile-feature content hash instead of pinning an unrelated
  historical token.

### observed local evidence

- focused: `node --test tests/leaderboard-pagination.test.js
  tests/saved-history-order.test.js` — 29 passed, 0 failed.
- repository-wide on the upstream-integrated `cf172e9` candidate:
  `bash scripts/test-local.sh full` — 195 passed, 0 failed.
- hygiene: `git diff --check` — clean.
- cache fingerprints at the final client gate:
  `calc/profile-tab.js` =
  `10f1a411ad563ea9349d10554bbdaead66aa11be6f7305eca571c0e13a9c099c`,
  `auth/profile-features.js` =
  `8d2d3c76efd5c1cc3d88587879e3c93a4faec4215667d204edcc626cf8548b30`,
  `auth/auth.js` =
  `889b415ee1cd9620091d764c3556ad6185414adfca53d9f0aa324d5a46ff4c67`,
  and `auth/auth.css` =
  `5e6c6ba35d051614c849cd652ddfcf0f287aab4d88043d11cac8ed60c9e20c48`.
- the final independent realized-diff pass surfaced an account-transition
  cache leak at the auth boundary. the repair and local/broadcast transition
  regressions above closed that finding. the independent re-gate passed on the
  then-current hashes with no remaining high- or medium-severity sql/client
  defect. the live continuation counterevidence below supersedes that gate as
  a claim of completeness while preserving what it actually checked.

### post-integration browser counterevidence and repair — 2026-12-01

after the integration reached `origin/master`, colette supplied direct browser
evidence from the trending surface: activating the first continuation changed
the status to **showing 80 of 291 phrases**, but the second page did not appear.
the pager then offered **retry load 40 more** and reported that it could not
load more. the already shown rows remained unchanged.

the server page had in fact resolved and entered client state. the split arose
afterward:

- `profileAppendPageRows` parsed the new rows inside a detached holder, then
  selected `Element.moveBefore` merely because chrome exposed the method;
- `moveBefore` rejected that detached-to-connected transfer with a hierarchy
  error, so no second-page nodes entered the connected list;
- the successful page had already increased `state.rows` from 40 to 80, which
  made the visible count advance despite the absent rows; and
- the chained promise catch treated the render exception as if the rpc had
  failed, producing a false retry state and risking a later request beyond the
  invisible page.

the local repair separates transport truth from render truth. newly parsed
detached rows now enter the list with `insertBefore`. the rpc rejection handler
is attached as the second `then` argument, so only an actual request rejection
enters retry. if incremental rendering still throws after a successful page,
the client rebuilds the active surface from the complete accepted state rather
than advancing invisibly or blaming the network.

focused regression evidence after this repair:

- `node --test tests/leaderboard-pagination.test.js
  tests/saved-history-order.test.js` — 31 passed, 0 failed;
- `bash scripts/test-local.sh full` — 197 passed, 0 failed;
- `git diff --check` — clean;
- repaired `calc/profile-tab.js` fingerprint —
  `8b167a9aa9c1b6cac3cee5337f62027ddfd6155f1e8eea1104bf21cc86e85edd`;
- one regression proves a connected list never calls `moveBefore` for freshly
  parsed detached rows; and
- one regression proves an incremental render exception preserves the
  successful page as ready state and reconciles it through a full render.

a deployed-browser second-page recheck remains pending at this evidence point.

### owner-reported production database evidence

colette ran the reviewed migration in one explicit transaction through the
supabase sql editor, then supplied the postflight results in this collaboration.
the following are owner-reported dashboard observations, not direct database
access by the implementing agent:

- all four exact function signatures existed after the transaction. each
  postflight row reported `security_definer`, empty protected search path,
  authenticated execute, anonymous refusal, snapshot binding, and cursor
  presence as true.
- the sql editor did not create a migration-history row. after the live
  catalog postflight passed, colette ran `supabase migration repair
  20261201000000 --status applied --remote`; the ledger then recorded
  `20261201000000_leaderboard_pagination`. repair changed bookkeeping only and
  did not replay the sql.
- a rollback-only request-context fixture selected a real contributor, set
  transaction-local authenticated claims and role, and called page one then
  page two for contributor ranking, newest phrases, the trending reaction
  feed, and that contributor's recent order. every surface issued and consumed
  a cursor, preserved one snapshot, and returned disjoint page identities.
- live totals in that fixture were 23 contributors, 6,309 published phrases,
  291 trending phrases, and 2,444 phrases for the largest contributor. this
  proves production rows beyond both earlier response ceilings exist; the
  fixture traversed the first boundary rather than all 2,444 rows.
- a fail-closed malformed-cursor fixture completed only after receiving the
  exact `Invalid leaderboard cursor` refusal. accepting the malformed token or
  producing a different error would have aborted the block.
- production-sized timing probes returned 23 ranking rows in 85.531 ms and
  40-row phrase pages in 14.760–88.530 ms. newest, trending, contributor-recent,
  and contributor-value-desc continuations all returned 40 rows with stable
  totals and another cursor; value-desc page one and two measured 27.189 ms and
  27.153 ms respectively.
- the normal newest-page outer plan measured 36.754 ms with 924 shared-buffer
  hits, no shared reads, and 188 temporary blocks read and written under
  `work_mem = 2184kB`. a transaction-local 16 MB differential removed all temp
  blocks while measuring 179.545 ms in that single sample. this establishes a
  small memory-bound spill but no demonstrated benefit from raising production
  memory; no index or function setting was added. the outer plpgsql plan does
  not expose its nested scan nodes, so the bounded spill remains a growth
  observation rather than a claim about one internal operator.

### explicitly unverified boundaries

- a real desktop browser exposed the continuation defect above, but the local
  repair has not yet been re-served and rechecked there. no 320-css-pixel,
  200-percent zoom, keyboard, touch, or reduced-motion pass has run against the
  repaired client. dom/state tests establish mechanics, not rendered comfort
  or assistive-technology output.
- the sql-editor request-context fixture reproduced supabase's authenticated
  role and claim settings but did not cross the deployed postgrest/browser
  wire. real-session rpc delivery remains part of the browser gate.
- only the first continuation boundary was exercised against production data;
  exhaustive traversal to row 2,444 and every sort mode remains represented by
  local deterministic tests until the client browser pass.
- local `master`, the feature branch, and `origin/master` currently meet at
  `5d70fe7fc67033ab845d7c8bf9e00b28087d59ee`. the continuation repair described
  above remains an uncommitted local delta; no repaired-client deployment or
  sibling-repository propagation is claimed.

## done when

- the accepted draft fingerprint is recorded before implementation begins.
- the implementation is reconciled against every invariant and acceptance row.
- the change atlas and review aperture are regenerated from the final spec
  fingerprint.
- focused, full-suite, migration, browser, accessibility, and independent
  realized-diff evidence are recorded with their unverified boundaries.
- the local commit and production migration were separately authorized; the
  migration was applied, postflight-tested, and ledgered as recorded above.
  the initial client integration is present on `origin/master`; the local
  continuation repair, any deployment, and sibling-repository work remain
  separate transitions.
