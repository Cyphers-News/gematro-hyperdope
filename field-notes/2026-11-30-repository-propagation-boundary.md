# repository propagation boundary: two products and one redundant pages copy

status: advisory field note; product/deployment decision pending  
recorded: 2026-11-30 america/phoenix (live probes reached github pages on 2026-12-01 utc)  
repositories inspected: `gematro-hyperdope@22aa417`, `cyphers-news.github.io@7c139ad` (`origin/main`), `ciphersnews@72e4270`  
owner action today: none; continue unrelated updates while netvoid reviews

## question

can shared updates be authored once without turning the deliberately
lightweight, ccru-forward `ciphers.news` application into a copy of the full
`cyphers.news` application?

the investigation also asked whether `cyphers-news.github.io` is a third
product or merely a redundant deployment-era copy.

## current conclusion

the evidence supports **two intended products and one redundant public copy**:

1. `gematro-hyperdope` is the full application deployed at
   `https://cyphers.news/`;
2. `ciphersnews` is the lightweight, ccru-forward application deployed at
   `https://ciphers.news/`;
3. `cyphers-news.github.io` independently serves a largely duplicated version
   of the full application at `https://cyphers-news.github.io/`, but does not
   currently serve either custom domain.

the third repository should not be treated as another propagation target
unless an owner identifies a distinct product or archival contract for it.
no repository, pages setting, domain, redirect, or deployment was changed
while recording this conclusion.

## live deployment evidence

on 2026-11-30 america/phoenix, direct https probes returned github pages for
all three public roots. each live document matched the corresponding local
`index.html` byte-for-byte:

| public root | matching repository | sha-256 of live and local `index.html` |
|---|---|---|
| `https://cyphers.news/` | `gematro-hyperdope` | `c057bc5586181fc06b730ffa2e9968f06b0456fe1db3cbf60166b3caf020685b` |
| `https://ciphers.news/` | `ciphersnews` | `99c3e0e9a3dd0516f4f29da07547a1be30a3d83b7112a8e9fea9a3748e400a04` |
| `https://cyphers-news.github.io/` | `cyphers-news.github.io` | `43f48846fa138c4dbbe44dcd3bfc3e5a9b1ffa9d29e77cf7e562a9ca9a5fa99e` |

the github-pages project paths behave as expected for repositories with custom
domains:

- `https://cyphers-news.github.io/gematro-hyperdope/` redirects to
  `https://cyphers.news/`;
- `https://cyphers-news.github.io/ciphersnews/` redirects to
  `http://ciphers.news/`, after which the site is served from github pages.

the latter http redirect is recorded as observed behavior, not endorsed as a
desired configuration. it is outside this note's propagation decision.

## repository-history evidence

the repositories have independent git roots rather than shared ancestry.
ordinary merging or cherry-picking therefore has no natural common base.

### `cyphers-news.github.io`

- began 2023-01-08 with an uploaded site;
- its initial `CNAME` contained `gematro.com`, then was deleted shortly after;
- was repopulated on 2026-08-02 with a site whose `CNAME` contained
  `cyphers.news`;
- at that august 2026 snapshot, 41 of its 50 tracked files were byte-identical
  at the same path to the same-day `gematro-hyperdope` snapshot;
- at the inspected current revisions, 123 of its 156 tracked files remain
  byte-identical at the same path to `gematro-hyperdope`.

this proves substantial source/deployment duplication. it does **not** prove
why a previous developer retained both repositories. the initial
`gematro.com` cname specifically prevents a confident claim that the entire
lineage was unaware github pages could use a custom domain.

### `gematro-hyperdope`

- began 2023-09-19 from the hyperdope/gematro lineage;
- currently contains 223 tracked files;
- contains the full feature surface, including the master decoder, forum,
  social replies, flat-earth material and guided tour;
- currently serves `cyphers.news` directly.

### `ciphersnews`

- began 2025-01-29 as an uploaded site and now serves `ciphers.news`;
- currently contains 118 tracked files;
- omits the full site's master decoder, forum, social replies, flat-earth
  material and tour;
- has an explicit ccru-forward development history, including changes to ccru
  ordering and defaults;
- uses an older ten-field cipher constructor, its own eight enabled defaults,
  and target-specific Based Atlanteanism formulas. those distinctions were
  preserved during the recent canonical-cipher port.

the owner's current working account is that `ciphers.news` was intentionally
created as the ccru-forward implementation. this product intent is consistent
with the repository history and current behavior. the precise historical
motivation for the duplicate full-site repository remains unconfirmed.

## consequence for propagation

the repositories should not be synchronized as three equal peers.

the smallest coherent topology is:

```text
gematro-hyperdope
  full cyphers.news product

ciphersnews
  lightweight ccru-forward product

cyphers-news.github.io
  redundant historical/public copy pending disposition
```

therefore the real maintenance problem is limited to sharing selected changes
between two intentionally different products.

## candidate shared-update shape

this is a proposal for later discussion, not an accepted plan.

shared changes could be authored once in a canonical source and projected into
each product's native representation. target-specific behavior would remain in
an explicit profile or overlay and would be protected by target-owned tests.

the recent cipher port is the strongest pilot candidate:

```text
canonical cipher catalog
  -> full-site generator / adapter
  -> ccru-site ten-field generator / adapter
  -> target-specific defaults and runtime overrides
  -> target tests
  -> reviewable downstream pull request
```

the shared catalog could own stable cipher identity, name, category, colour,
character table, value table and description. each target would continue to
own enabled defaults, feature availability, constructor adaptation and runtime
overrides. in particular, generation must not overwrite ciphers.news's
ccru-first defaults or Based Atlanteanism formulas.

automation should open a downstream pull request rather than directly pushing
or deploying. the target repository's tests must fail closed if projection
changes its local invariants.

possible later shared strata include calculation primitives, narrowly common
persistence/security repairs and ui-independent utilities. whole-file copying
of the current calculator directories is not a viable seam: their central
files differ by thousands of lines and several full-site modules do not exist
in `ciphersnews`.

## approaches not presently recommended

- treating `cyphers-news.github.io` as a third product to maintain;
- replacing `ciphersnews` with a full clone whose extra features are merely
  hidden;
- blind copying of `calc/` or other directories;
- routine cherry-picking across repositories with independent git roots;
- runtime loading of shared application code from another public domain;
- direct automated pushes to either live-site branch.

## decisions waiting for netvoid

1. does `cyphers-news.github.io` have any intended audience, archival role or
   behavior distinct from `gematro-hyperdope`?
2. if not, should its public root first become a reversible redirect to
   `https://cyphers.news/`, or should pages be disabled and the repository
   archived immediately?
3. for the two intended products, is the desired scope “author shared changes
   once, keep target-specific changes local,” or “all authoring happens in one
   monorepo and both public repositories are generated projections”?
4. may the canonical cipher catalog be used as the first bounded propagation
   experiment after a separate implementation proposal is reviewed?

## deferred state

- no propagation tooling or shared catalog was created;
- no repository role was changed;
- no github pages setting, custom domain or dns record was changed;
- no repository was archived, redirected, committed, pushed or deployed;
- this note records evidence and candidate shapes only;
- unrelated updates may proceed without treating this note as an approved
  architecture;
- next transition: netvoid reviews the repository roles and chooses whether to
  retire/redirect the redundant pages site and whether to authorize a bounded
  propagation proposal.
