# spec: mobile corner icons and control placement

status: accepted

> **continuity role:** proposed transition
> **owner:** cyphers technical owner (colette); net is the designated approver
> **requested by:** net
> **drafted by:** daskala, with net
> **created:** 2026-11-22
> **grounded against:** `22aa417` (origin/master)
> **accepted:** 2026-11-22 by net (designated approver): "i approve the spec and
> build" (spec and build approval). draft sha256
> `bf55c102e7702e3c3b73fcd4c366a95e8e2db2443fcac1449a73d8a145208f17`.
> change 2 (select icon) was held until colette accepted the decision-2
> amendment: accepted 2026-11-22 by colette (owner): "that's fine!".
> **rev 2 (change 5) accepted:** 2026-11-30 by net (designated approver): "i
> approve the spec" / "i approve the build" (spec and build approval). draft
> sha256 `6751181acbcc6422d030d82a5a5511bfc7334a087f4a905cd65f2d9152c78e93`.
> **amends:** `specs/calculator-history-batch-and-share-card.md` decision 2
> (selection control placement) — needs colette's acceptance as that spec's
> owner, in addition to net's approval.

only the designated approver may change `status`. implementation requires a
separate explicit "approved to build".

## owner view (net, 2026-11-22)

1. "on mobile the right top fx are clipping over numogram on iphone chrome.
   can you make sure mobile layout has no clipping over those" — chose
   mockup **D**.
2. the history select/delete icon: "not on top of the results like that …
   people screenshot our calc and it looks too clunky there" -> "put this icon
   the select and delete to the right of the display icon".
3. "move new phrases go first … under Match drop down under [numerology
   mode]; can keep ignore comments where it is" (confirmed).
4. (rev 2, 2026-11-30) "i think the top left and top right's buttons need to
   all be the same size and on the exact same height on the page so may we
   resize and align both desktop and mobile so its consistent" -> picks: all
   small (match the left), same brightness, add to this PR, keep the right
   pair's big tap areas (A).

## grounded facts

- every phone lays the page out at 520px (`<meta name="viewport"
  content="width=520">`).
- `#calcOptionsPanel` reserves 3.2em per side for ONE fixed corner icon
  (styles.css ~802). the right corner now has two (`#focusModeBtn` at
  .6em+50px, `#shareResultBtn` at .6em; 44px each), so at 520px the Numogram
  tab box overlaps both (headless chromium; net's iphone chrome screenshot).
  desktop 1366px: no overlap.
- the select control is `histSelectModeBtn`, rendered into the first history
  header cell by `histSelectionModeButtonHtml()` (calc.js ~2310); it toggles
  `histSelectionMode` via `histSelectionToggleMode(event)`.
- "New Phrases Go First" (`chkbox_NPGF`, `conf_NPGF`, `optNewPhrasesGoFirst`)
  is in the ⚙ display panel (`toggleFocusOptionsPanel`, "Phrases" group),
  beside "Ignore Comments [...]".

## changes

1. **no clipping (D).** below the 911px breakpoint, the nav reserves room for
   the two right-corner icons and the one left (sliders) icon, and tabs use
   tighter side padding, so Cyphers, Matches, Features and Numogram stay on
   the first row (net's mockup D, confirmed with her screenshot). desktop
   spacing unchanged.
2. **select icon in the top-left corner.** a fixed icon directly to the right
   of the ⚙ display icon, the SAME size as ⚙ (2.2em box), on phones and
   desktop alike (net, 2026-11-22: "it should be the size of the display
   dropdown icon and right next to it"; mockup approved "yes"). to keep
   Numogram on the first phone row, the phone nav reserves 0.6em+56px on the
   left and phone tab side padding is 0.4em (measured: no overlap at 520px), calling the same
   `histSelectionToggleMode`. the history header no longer shows it. the
   selection toolbar (count, Select visible, Remove, Cancel) and all
   selection/removal behaviour are unchanged.
3. **New Phrases Go First** moves to Matches → Match, after Numerology Mode,
   same id, handler and saved setting. "Ignore Comments [...]" stays in the ⚙
   panel, which keeps its "Phrases" heading for it.
4. quick guide text that names these places is updated; changed assets get
   fresh cache keys.
5. **(rev 2) the four corner icons match.** ⚙, the select icon, Focus and
   Share are drawn the same visible size (the select icon's size, about
   15px of glyph) and their middles sit on one line (within 1px), on phones
   (520px layout) and desktop. all four rest at the same brightness (the left
   pair's 85%) and go full brightness on hover. the right pair keep their 44px
   touch targets (batch/share decision 6, unchanged), shifted up so their
   middles line up with the left pair; so they stay further apart than the
   left pair (net: "A"). the ⚙ glyph is enlarged to match; ⚙'s and the select
   icon's boxes and positions are unchanged. Focus mode's "on" colour is
   unchanged.

## my decisions (daskala) for review

- the corner select icon is **hidden in Focus mode** (like the nav), so clean
  screenshots never show it; ⚙ and the right-corner icons behave as today.
- when selection mode is on, the corner icon shows its "on" state (as the
  header button did); the toolbar stays above the history table.
- (resolved 2026-11-22: icon beside ⚙ at ⚙'s size; tighter phone tabs keep
  Numogram on row 1. tap target is ⚙-sized, below the 44px guideline, as ⚙
  already is.)

- (rev 2) "same size" is judged on the drawn glyph (measured ink), not the
  box: boxes differ by design (2.2em left, 44px right). glyph sizes are tuned
  by render until the measured ink matches within 1.5px.
- (rev 2) resting brightness 85% for all four; the right pair were 55%.

## change shape

| dimension | changed? | proof |
|---|---:|---|
| user-visible behavior | yes: layout, icon position, one option moved | renders at 520px and 1366px with overlap check; net's iphone check |
| persisted state | no (same option ids and saved names) | tests: ids/handlers unchanged |
| lifecycle | no (selection state machine unchanged) | existing history-batch tests pass |
| normative contract | yes: amends batch/share decision 2 | colette's acceptance |

risk: amber (ordinary UI; selection/removal logic untouched).

## done when

- net approves this spec, colette accepts the decision-2 amendment, then net
  says "approved to build";
- at 520px no nav tab box intersects any fixed corner icon (automated check),
  signed out and signed in (net's iphone check covers the signed-in row);
- the history header has no select button; the corner icon enters/leaves
  selection mode and is hidden in Focus mode;
- New Phrases Go First appears once, under Matches → Match, and still toggles
  `optNewPhrasesGoFirst`; Ignore Comments still in the ⚙ panel;
- (rev 2) a render check at 520px and 1366px measures each icon's drawn glyph:
  sizes within 1.5px of each other, middles within 1px; right touch targets
  still 44x44; no nav tab or input under any icon; same resting opacity;
- `bash scripts/test-local.sh safety` and `full` pass; one diff review; colette
  reviews the PR.

## evidence (changes 1, 3, 4; 2026-11-22)

- headless chromium, signed out: no nav tab box intersects `.focusOptionsBtn`,
  `#focusModeBtn` or `#shareResultBtn` at 390px and 430px phones (520px
  layout), 1024px or 1366px. phones: two tab rows (Cyphers Matches Features
  Numogram / Export About Matrix Login), matching net's mockup D. signed-in row not checked (no account in the
  sandbox): net's iphone check.
- New Phrases Go First renders once, in Matches → Match after Numerology
  Mode; clicking its label toggles `optNewPhrasesGoFirst`. Ignore Comments
  stays in the ⚙ panel.
- `tests/matches-menu.test.js` now covers the moved option (handler, order,
  restored value, not in the ⚙ panel); 4 of 5 tests fail on `22aa417`.
- safety 55/55, full 166/166.
- change 2 (2026-11-22, after colette's acceptance): the select launcher is
  drawn into a fixed `#histSelectCorner` slot beside ⚙ (2.2em, same as ⚙);
  the table header has none. headless chromium at 390/430/1024/1366px: the
  slot is empty before any history; with history it sits at ⚙'s size beside
  it; no nav tab under any corner icon; phones keep Cyphers..Numogram on row
  1; clicking it enters selection mode (toolbar, row checkboxes,
  aria-pressed=true) and again leaves it; hidden in Focus mode; no page
  errors. `tests/history-batch.test.js` has a placement test (fails on
  `e83c05f`). safety 55/55, full 167/167.
- pre-existing, not in this slice: at 1024px the focus icon's 44px hit box
  overlaps the highlight box corner by about 8×4px (identical on `22aa417`);
  filed as a follow-up.
