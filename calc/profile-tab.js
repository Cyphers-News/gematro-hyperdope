// ========================= Profile tab ============================
//
// Top-level panel for account features: your saved entries, phrases you have
// published, and the contributor leaderboard.
//
// Signed-out visitors get a sign-in prompt rather than a broken panel; the
// calculator itself never requires an account.

var profileMenuOpened = false
var profileTabActive = "presets" // presets first: it is the tab you act from
var profileSubmitMap = {}   // phrase -> submission id, for rows already published

// ---- hide published (Saved tab) ----------------------------------------
//
// A per-browser display preference, not account data - it is about how this
// screen looks, not what is saved, so localStorage is enough and there is no
// migration to run. Defaults to hidden: a published entry already has its own
// place (the leaderboard, and the "Published, no longer saved" section for
// the ones that left Saved entirely), so leaving every one of them expanded
// inside Saved as well is the thing that made the tab feel enormous.
var PROFILE_HIDE_PUBLISHED_KEY = "profileHidePublished"

function profileHidePublishedGet() {
	try {
		var v = window.localStorage.getItem(PROFILE_HIDE_PUBLISHED_KEY)
		return v === null ? true : v === "1" // unset = default = hidden
	} catch (e) { return true }
}

function profileHidePublishedSet(hidden) {
	try { window.localStorage.setItem(PROFILE_HIDE_PUBLISHED_KEY, hidden ? "1" : "0") } catch (e) {}
}

function profileTogglePublished() {
	profileHidePublishedSet(!profileHidePublishedGet())
	renderProfileEntries()
}

function toggleProfileMenu() {
	if (!profileMenuOpened) {
		closeAllOpenedMenus()
		profileMenuOpened = true
		renderProfilePanel()
	} else {
		document.getElementById("profileMenuArea").innerHTML = ""
		profileMenuOpened = false
		profileResetLeaderboardPages()
	}
}

function profileSetTab(tab) {
	profileTabActive = tab
	renderProfilePanel()
}

function renderProfilePanel() {
	var area = document.getElementById("profileMenuArea")
	if (area === null) return

	// Submit was folded into Saved: a phrase and whether it is published are
	// one thing, and two tabs meant publishing in one and withdrawing in the
	// other. Anything still asking for the old tab lands on Saved - done here
	// rather than in the dispatcher below, so the tab row draws the right
	// button as highlighted on the same pass.
	if (profileTabActive === "submissions") profileTabActive = "entries"

	var o = '<div class="colorControlsBG profileBG">'
	o += '<input class="closeMenuBtn" type="button" value="&#215;" onclick="closeAllOpenedMenus()">'

	if (typeof authUser === "undefined" || authUser === null) {
		profileResetLeaderboardPages()
		o += '<div class="profileSignedOut">'
		o += '<div class="profileSignedOutTitle">Sign in to use your profile &mdash; it\'s <span class="authFree">FREE</span></div>'
		o += '<div class="profileSignedOutText">Saved entries, submissions and the leaderboard need an account. '
		o += 'No cost, no card, <b>cancel anytime</b> &mdash; and the calculator itself stays free to use without one.</div>'
		// One button, same as the nav: signing in is the way in whether or not you
		// have an account yet, and the sign-in page offers to make you one.
		o += '<div class="profileSignedOutBtns">'
		o += '<a class="intBtn3 profileCta profileCtaPrimary" href="login.html">Sign in</a>'
		o += '</div></div></div>'
		area.innerHTML = o
		return
	}

	// Ordered in runs - what you work with, who you work with, then the account
	// itself - and separated by a gap rather than by a heading. An earlier
	// version put a "WORKSPACE" / "COMMUNITY" / "ACCOUNT" label at the head of
	// each run. Two things were wrong with it: the labels sat inline at tab
	// size and looked clickable when they were not, and because this row wraps
	// they did not stay at the head of their run anyway - ACCOUNT would land
	// mid-line beside Community's tabs. Whitespace cannot be clicked, and it
	// wraps without lying.
	o += '<div class="profileTabs">'
	o += profileTabBtn("presets", "✅ Presets")
	o += profileTabBtn("csv", "📄 CSV")
	o += profileTabBtn("entries", "💾 Saved", "profileTabRun")
	o += profileTabBtn("leaderboard", "🏆 Leaders")

	o += profileTabBtn("friends", "💬 Social", "profileTabRun")
	o += profileTabBtn("chart", "🔮 Chart")

	o += profileTabBtn("account", "⚙ Account", "profileTabRun")
	o += '</div>'

	o += '<div id="profileBody" class="profileBody"><div class="profileLoading">Loading…</div></div>'
	o += '</div>'
	area.innerHTML = o

	// Friends' badge is otherwise only ever painted by the 20s poll (which
	// silently no-ops while this panel is closed) or by opening Friends
	// itself - paint it fresh the instant the panel opens on any tab, from
	// whatever the poll already has cached, so it never takes a click to see.
	if (typeof friendsRefreshBadge === "function") friendsRefreshBadge()

	// anything still in flight from the previous tab is now stale
	profileRenderSeq++

	if (profileTabActive === "entries") renderProfileEntries()
	else if (profileTabActive === "presets") renderProfilePresets()
	else if (profileTabActive === "csv") renderProfileCsv()
	else if (profileTabActive === "chart") renderProfileChart()
	else if (profileTabActive === "leaderboard") renderProfileLeaderboard()
	else if (profileTabActive === "friends") renderProfileFriends()
	else renderProfileAccount()
}

// extra is for profileTabRun, which puts a gap before the first tab of a run
function profileTabBtn(id, label, extra, title) {
	var on = (profileTabActive === id) ? " profileTabOn" : ""
	var elId = "profileTab" + id.charAt(0).toUpperCase() + id.slice(1)
	return '<input class="intBtn3 profileTab'+on+(extra ? " " + extra : "")+'" id="'+elId+'" type="button" value="'+label+'"'+(title ? ' title="'+title+'"' : '')+' onclick="profileSetTab(&quot;'+id+'&quot;)">'
}

// Every tab loads over the network, so a slow tab's response can land after
// the user has already moved to another one and paint the wrong content into
// it. Each render is stamped with the tab that started it, and a write is
// dropped if that is no longer the tab on screen.
var profileRenderSeq = 0

function profileBody(html, token) {
	if (token !== undefined && token !== profileRenderSeq) return // stale response
	var el = document.getElementById("profileBody")
	if (el === null) return

	// Every tab here re-renders by replacing this whole element, including
	// whatever input the user is mid-typing into (most noticeably the Saved
	// search box, which re-renders on a debounce timer while typing is still
	// going). That drops focus and the cursor position, so the id and
	// selection are captured before the swap and restored on the new node
	// after - otherwise every pause in typing kicks the cursor out and the
	// next character has to be preceded by clicking back in.
	var active = document.activeElement
	var restoreId = null, selStart = null, selEnd = null
	if (active && el.contains(active) && active.id && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
		restoreId = active.id
		selStart = active.selectionStart
		selEnd = active.selectionEnd
	}

	el.innerHTML = html

	if (restoreId !== null) {
		var revived = document.getElementById(restoreId)
		if (revived !== null) {
			revived.focus()
			if (typeof selStart === "number" && typeof revived.setSelectionRange === "function") {
				revived.setSelectionRange(selStart, selEnd)
			}
		}
	}
}

function profileErr(err) {
	if (authExpiredJwtError(err)) {
		return '<div class="profileNote profileWarn">Your session expired. Check your device’s date and time, then reload the page. If it still fails, sign in again.</div>'
	}
	var m = (err && err.message) ? err.message : String(err)
	if (m.indexOf("does not exist") > -1 || m.indexOf("schema cache") > -1) {
		return '<div class="profileNote profileWarn">This feature needs its database migration to be run. See AUTH-SETUP.md.</div>'
	}
	return '<div class="profileNote profileWarn">'+authEsc(m)+'</div>'
}

// ---- saved entries ----------------------------------------------------

// profileRenderSeq only changes when the whole profile panel changes tabs.
// Saved can launch several searches while staying on this tab, so it needs a
// second token: any keystroke invalidates the response already in flight
// before the debounce timer launches the replacement request.
var profileEntriesRequestSeq = 0

function renderProfileEntries(requestSeq) {
	var entryTok = (typeof requestSeq === "number") ? requestSeq : ++profileEntriesRequestSeq
	if (entryTok !== profileEntriesRequestSeq) return
	var tok = profileRenderSeq
	var term = ""
	var box = document.getElementById("profileSearch")
	if (box !== null) term = box.value

	// Push anything typed since the last sync before reading the list back.
	// The sync is on a timer, so without this a phrase entered moments ago is
	// simply not on the server yet and the tab looks like it has missed it -
	// which is why it took a second open to show up.
	var ready = (typeof histSyncFlush === "function") ? histSyncFlush() : Promise.resolve()

	// Both halves at once. Saved and Submit used to be separate tabs, which
	// meant publishing a phrase in one and withdrawing it in the other, with
	// no single place that answered "what have I got, and which of it is
	// public".
	Promise.all([
		ready.then(function () { return entriesSearch(term, 200) }),
		submissionsList(200)
	]).then(function (both) {
		if (tok !== profileRenderSeq || entryTok !== profileEntriesRequestSeq) return
		var rows = both[0], subs = both[1]

		var byPhrase = {}
		subs.forEach(function (sub) { byPhrase[sub.phrase] = sub })
		profileSubmitMap = byPhrase

		// Whether the box, as it stands, would add a new phrase rather than just
		// filter - a non-empty term with no exact (case-insensitive) match among
		// what came back. Decides both whether the add button is live and what
		// Enter does, so the two never disagree about what a submit will do.
		var trimmed = term.trim()
		var exactHit = trimmed !== "" && rows.some(function (r) { return r.phrase.toLowerCase() === trimmed.toLowerCase() })
		var canAdd = trimmed !== "" && !exactHit

		var o = ''
		o += '<div class="profileSearchRow">'
		o += '<input type="text" id="profileSearch" class="profileSearchInput" placeholder="Search, or type a new phrase and press Enter…" value="'+authEsc(term)+'" oninput="profilePreviewUpdate();profileSearchDebounced()" onkeydown="if(event.keyCode===13)profileAddFromSearch()">'
		o += '<button type="button" class="profileMiniBtn profileAddBtn" id="profileAddBtn" onclick="profileAddFromSearch()" title="Save this as a new phrase"'+(canAdd ? '' : ' disabled')+'>+ Add</button>'
		o += '<span class="profileCount">'+rows.length+(rows.length === 200 ? "+" : "")+'</span>'
		o += '</div>'
		// Live value preview - calculated with whatever cipher the calculator
		// itself has open, so the number here is never a second, different
		// answer from the one the phrase would get once it is actually entered.
		o += '<div class="profilePreview" id="profilePreview">'+profilePreviewHtml(term)+'</div>'

		if (rows.length === 0 && subs.length === 0) {
			o += '<div class="profileNote">'+(term ? "Nothing matches that. Press Enter to save it as a new phrase." : "No saved phrases yet. Anything you enter in the calculator is saved here automatically.")+'</div>'
			profileBody(o, tok)
			return
		}

		// Published entries get their own space back: a phrase that is already
		// public has the leaderboard as its home, so by default this list shows
		// only what is still just yours, with a one-line toggle to bring the rest
		// back rather than every row carrying a badge and a Withdraw button.
		var unpublished = [], published = []
		rows.forEach(function (r) {
			(byPhrase[r.phrase] ? published : unpublished).push(r)
		})

		function renderEntryRow(r) {
			var sub = byPhrase[r.phrase]
			var refused = profileSubmitRejected[r.phrase]
			var s = ''
			s += '<div class="profileRow'+(refused ? ' profileRowRefused' : '')+'">'
			s += '<span class="profileRowPhrase" onclick="profileUsePhrase(&quot;'+authEscJs(r.phrase)+'&quot;)" title="Send to the calculator">'+authEsc(r.phrase)+'</span>'
			s += '<span class="profileRowActions">'
			if (sub) {
				// published: show what it was published as, and the way back out
				s += '<span class="profileBadge profileBadgeOk" title="Published to the leaderboard">'
				s += sub.cipher ? authEsc(sub.cipher) + (sub.value !== null && sub.value !== undefined ? ' ' + sub.value : '') : 'published'
				s += '</span>'
				s += '<button class="profileMiniBtn profileMiniDanger" onclick="profileWithdraw(&quot;'+sub.id+'&quot;)" title="Remove it from the leaderboard. The phrase stays saved.">Withdraw</button>'
			} else if (refused) {
				s += '<span class="profileBadge profileBadgeBad" title="'+authEsc(refused)+'">blocked</span>'
			} else {
				// the cipher arrives prefilled from whatever is selected, so
				// publishing stays one click unless you want to change it
				s += profileCipherSelect(r.id, r.phrase)
				s += '<button class="profileMiniBtn" onclick="profileSubmit(&quot;'+authEscJs(r.phrase)+'&quot;,&quot;'+r.id+'&quot;)" title="Publish this phrase to the leaderboard">Submit</button>'
			}
			s += '<button class="profileMiniBtn profileMiniDanger" onclick="profileDeleteEntry(&quot;'+r.id+'&quot;,&quot;'+authEscJs(r.phrase)+'&quot;)" title="Remove from your saved history">&#215;</button>'
			s += '</span>'
			if (refused) s += '<div class="profileRowWhy">'+authEsc(refused)+'</div>'
			s += '</div>'
			return s
		}

		if (unpublished.length) {
			o += '<div class="profileList">'
			unpublished.forEach(function (r) { o += renderEntryRow(r) })
			o += '</div>'
		}

		// A submission outlives the saved phrase it came from - deleting the
		// entry does not withdraw it. Without this those become unwithdrawable,
		// which is the one thing the old Submit tab was still needed for.
		var orphans = subs.filter(function (sub) {
			if (term && sub.phrase.toLowerCase().indexOf(term.toLowerCase()) === -1) return false
			for (var i = 0; i < rows.length; i++) if (rows[i].phrase === sub.phrase) return false
			return true
		})

		var hidePublished = profileHidePublishedGet()
		var publishedTotal = published.length + orphans.length
		if (publishedTotal) {
			o += '<div class="profilePublishedSep"></div>'
			o += '<div class="profilePublishedToggle" onclick="profileTogglePublished()">'
			o += (hidePublished ? '&#9656; Show' : '&#9662; Hide') + ' published to leaderboard (' + publishedTotal + ')'
			o += '</div>'
		}

		if (!hidePublished && published.length) {
			o += '<div class="profileList">'
			published.forEach(function (r) { o += renderEntryRow(r) })
			o += '</div>'
		}

		if (!hidePublished && orphans.length) {
			o += '<div class="profileSectionTitle">Published, no longer saved</div>'
			o += '<div class="profileList">'
			orphans.forEach(function (sub) {
				o += '<div class="profileRow">'
				o += '<span class="profileRowPhrase" onclick="profileUsePhrase(&quot;'+authEscJs(sub.phrase)+'&quot;)">'+authEsc(sub.phrase)+'</span>'
				o += '<span class="profileRowActions">'
				o += '<span class="profileBadge profileBadgeOk">'
				o += sub.cipher ? authEsc(sub.cipher) + (sub.value !== null && sub.value !== undefined ? ' ' + sub.value : '') : 'published'
				o += '</span>'
				o += '<span class="profileWhen">'+new Date(sub.created_at).toLocaleDateString()+'</span>'
				o += '<button class="profileMiniBtn profileMiniDanger" onclick="profileWithdraw(&quot;'+sub.id+'&quot;)">Withdraw</button>'
				o += '</span></div>'
			})
			o += '</div>'
		}

		o += '<div class="profileNote profileFoot profileRules">'
		o += '<div class="profileRule">&#128274; Saving is private &mdash; everything here is yours alone.</div>'
		o += '<div class="profileRule">&#128065; A phrase only becomes public when you press <b>Submit</b>.</div>'
		o += '<div class="profileRule">&#128683; A phrase already in the database, or already published by someone else, cannot be submitted again.</div>'
		o += '</div>'
		profileBody(o, tok)
	}).catch(function (err) {
		if (tok !== profileRenderSeq || entryTok !== profileEntriesRequestSeq) return
		profileBody(profileErr(err), tok)
	})
}

var profileSearchTimer = null
function profileSearchDebounced() {
	clearTimeout(profileSearchTimer)
	var entryTok = ++profileEntriesRequestSeq
	var tabTok = profileRenderSeq
	profileSearchTimer = setTimeout(function () {
		if (tabTok !== profileRenderSeq) return
		renderProfileEntries(entryTok)
	}, 250)
}

// ---- live value preview -------------------------------------------------
//
// Whatever cipher the calculator itself currently has open (breakCipher),
// falling back to the first enabled one if nothing is selected yet - never a
// cipher chosen specially for this box, so the number always matches what the
// calculator would show for the same phrase.
function profilePreviewCipher() {
	if (typeof cipherList === "undefined") return null
	if (typeof breakCipher !== "undefined" && breakCipher) {
		for (var i = 0; i < cipherList.length; i++) {
			if (cipherList[i].cipherName === breakCipher) return cipherList[i]
		}
	}
	for (var j = 0; j < cipherList.length; j++) {
		if (cipherList[j].enabled) return cipherList[j]
	}
	return null
}

// gemForMatching() is the same function Find Matches and the database query
// use, so this is never a second, slightly-different implementation of
// gematria living only in this panel.
function profilePreviewHtml(term) {
	var phrase = term.trim()
	if (phrase === "") return ""
	var ciph = profilePreviewCipher()
	if (ciph === null || typeof gemForMatching !== "function") return ""
	var val = gemForMatching(ciph, phrase)
	if (typeof val !== "number" || isNaN(val)) return authEsc(ciph.cipherName) + ": &mdash;"
	return authEsc(ciph.cipherName) + ": <b>" + val + "</b>"
}

// Called on every keystroke in the search box, and again whenever the
// calculator's own cipher selection changes (see updateWordBreakdown() in
// breakdown.js) - a local computation, not a network round trip, so there is
// nothing to debounce.
function profilePreviewUpdate() {
	var el = document.getElementById("profilePreview")
	var box = document.getElementById("profileSearch")
	if (el === null || box === null) return
	el.innerHTML = profilePreviewHtml(box.value)
}

// ---- adding a phrase from the search box --------------------------------
//
// The Saved tab used to be read-only: a phrase only ever arrived here by
// being typed into the calculator itself. This reuses the exact same
// function that does - addPhraseToHistory() - so a phrase saved from here
// behaves identically to one saved from the calculator, rather than a
// second, parallel way of getting a phrase into the account.
function profileAddFromSearch() {
	var box = document.getElementById("profileSearch")
	if (box === null) return
	var phrase = box.value.trim()
	if (phrase === "") return

	var btn = document.getElementById("profileAddBtn")
	if (btn !== null && btn.disabled) { // already saved verbatim - nothing to add
		if (typeof displayCalcNotification === "function") displayCalcNotification("Already saved", 1600)
		return
	}
	if (typeof addPhraseToHistory !== "function") return

	addPhraseToHistory(phrase, true)
	if (typeof histSyncFlush === "function") histSyncFlush()
	box.value = ""
	if (typeof displayCalcNotification === "function") displayCalcNotification("Saved: " + phrase, 2000)
	renderProfileEntries()
}

// Loads a phrase into the calculator without committing it to history.
// Typing normally redraws the enabled-cipher summary and word breakdown through
// phraseBox's input handler. Assigning .value does not fire that handler, so a
// phrase chosen here must mirror the same two redraws. Enter remains the only
// action that adds the phrase to history.
// Turns on the cipher a leaderboard entry was published in, so the value on the
// chip is one you can actually see. Returns false when the cipher no longer
// exists, which is possible for an old submission.
function profileEnableCipher(name) {
	if (!name || typeof cipherList === "undefined") return false
	for (var i = 0; i < cipherList.length; i++) {
		if (cipherList[i].cipherName !== name) continue
		if (!cipherList[i].enabled) {
			cipherList[i].enabled = true
			var box = document.getElementById("cipher_chkbox" + i)
			if (box !== null) box.checked = true
			if (typeof updateTables === "function") updateTables()
		}
		return true
	}
	return false
}

function profileUsePhrase(p, keepPanel, cipher) {
	var box = document.getElementById("phraseBox")
	if (box === null) return
	box.value = p
	if (typeof updateEnabledCipherTable === "function") updateEnabledCipherTable()
	if (typeof updateWordBreakdown === "function") updateWordBreakdown(breakCipher, false, false)

	// Enabling the cipher is the one thing that does move the workspace, and
	// deliberately: without it the entry says 74 and the calculator shows no
	// column that can produce it. A newly enabled cipher redraws all tables.
	var shown = false
	if (cipher) {
		shown = profileEnableCipher(cipher)
	}
	// Browsing someone's contributions is a list you work through, so picking
	// one leaves the leaderboard up rather than closing the panel out from
	// under you. Everywhere else, closing puts the input back in reach.
	if (!keepPanel) {
		closeAllOpenedMenus()
		box.focus()
		box.select()
	}
	var msg = "Loaded: " + p + " — press Enter to add it"
	if (shown) msg = "Loaded: " + p + " — " + cipher + " is on, press Enter to add it"
	displayCalcNotification(msg, 2200)
}

// Deleting the row on its own does not stick. The sync mirrors the local
// history table up to the server, so a phrase still sitting in sHistory is
// simply re-uploaded on the next pass and the entry reappears - which is why
// saved entries could not be deleted at all. Clearing histSyncLastHash made it
// worse by forcing that pass to run immediately.
//
// Find Matches keeps the complete pre-filter list in userHistory while
// sHistory holds only the visible subset. An explicit delete is not filtering:
// it must reach both representations or the next sync restores the phrase from
// the pre-filter copy. So the phrase goes from local history first, and the row
// follows.
function profileHistoryWithoutPhrase(history, phrase) {
	var keep = []
	for (var i = 0; i < history.length; i++) {
		if (history[i] !== phrase) keep.push(history[i])
	}
	return keep
}

function profileDeleteEntry(id, phrase) {
	if (phrase !== undefined) {
		if (typeof userHistory !== "undefined" && Array.isArray(userHistory)) {
			userHistory = profileHistoryWithoutPhrase(userHistory, phrase)
		}
		if (typeof sHistory !== "undefined" && Array.isArray(sHistory)) {
			var keep = profileHistoryWithoutPhrase(sHistory, phrase)
			if (keep.length !== sHistory.length) {
				sHistory = keep
				if (typeof updateHistoryTable === "function") updateHistoryTable()
			}
		}
	}
	entriesDelete(id).then(function () {
		renderProfileEntries()
	}).catch(function (err) { profileBody(profileErr(err)) })
}

// A cipher picker for one row, preselected to whatever is currently active so
// the usual case is still a single click. Enabled ciphers are listed first
// because they are the ones being worked in.
//
// A plain <select> of two hundred-odd ciphers is only usable if you already
// know where yours sits in the list, so this is a text box that filters as you
// type. It keeps the id the Submit button reads, and it can only ever hold a
// real cipher name: profileCiphCommit() snaps anything else back.
function profileCipherSelect(rowId, phrase) {
	if (typeof cipherList === "undefined") return ""
	var pick = (typeof submissionCipherDefault === "function") ? submissionCipherDefault() : null
	if (!pick && cipherList.length) pick = cipherList[0].cipherName

	var o = '<span class="profileCiphPick">'
	o += '<input type="text" class="profileCiphSelect profileCiphInput" id="ciph_'+rowId+'"'
	o += ' value="'+authEsc(pick || "")+'" data-valid="'+authEsc(pick || "")+'" data-phrase="'+authEsc(phrase || "")+'"'
	o += ' autocomplete="off" spellcheck="false" placeholder="Type to search…"'
	o += ' title="Which cypher makes this interesting? Type to search.">'
	o += '<span class="profileCiphVal" id="ciphVal_'+rowId+'">'+profileCiphValHtml(pick, phrase)+'</span>'
	o += '</span>'
	return o
}

// The value this phrase would get under the currently picked cypher, in that
// cypher's own colour - shown before Submit is pressed, not only after, since
// which cypher makes the phrase worth publishing is exactly the decision this
// row exists to make.
function profileCiphValHtml(cipherName, phrase) {
	if (!cipherName || !phrase || typeof cipherList === "undefined" || typeof gemForMatching !== "function") return ""
	var c = null
	for (var i = 0; i < cipherList.length; i++) if (cipherList[i].cipherName === cipherName) { c = cipherList[i]; break }
	if (c === null) return ""
	var val = gemForMatching(c, phrase)
	// wheel cyphers substitute symbols rather than adding up to a number -
	// nothing to preview there
	if (typeof val !== "number" || !isFinite(val)) return ""
	var col = ' style="color: hsl('+c.H+' '+c.S+'% '+c.L+'%)"'
	return '<span'+col+'>= '+authEsc(String(val))+'</span>'
}

function profileCiphValRefresh(input) {
	if (!input) return
	var rowId = input.id.replace(/^ciph_/, "")
	var span = document.getElementById("ciphVal_"+rowId)
	if (span === null) return
	span.innerHTML = profileCiphValHtml(input.value, input.getAttribute("data-phrase"))
}

// ---- searchable cipher picker -----------------------------------------
//
// One menu, moved to whichever box has focus, and parented to <body> rather
// than to the row: the saved-entries list is a 340px scroll box, so a menu
// living inside it would be cut off on every row near the bottom.

var profileCiphInput = null // the box the open menu belongs to

function profileCiphSets() {
	var on = [], off = []
	if (typeof cipherList === "undefined") return { on: on, off: off, all: [] }
	for (var i = 0; i < cipherList.length; i++) {
		(cipherList[i].enabled ? on : off).push(cipherList[i].cipherName)
	}
	return { on: on, off: off, all: on.concat(off) }
}

// the part you typed, shown in bold inside each name
function profileCiphMark(name, q) {
	if (q === "") return authEsc(name)
	var i = name.toLowerCase().indexOf(q)
	if (i < 0) return authEsc(name)
	return authEsc(name.slice(0, i)) + '<b>' + authEsc(name.slice(i, i + q.length)) + '</b>' + authEsc(name.slice(i + q.length))
}

function profileCiphMenuHtml(term) {
	var sets = profileCiphSets()
	var q = String(term || "").trim().toLowerCase()
	var o = ""

	var group = function (label, arr) {
		var hits = []
		for (var i = 0; i < arr.length; i++) {
			if (q === "" || arr[i].toLowerCase().indexOf(q) > -1) hits.push(arr[i])
		}
		if (hits.length === 0) return
		o += '<div class="profileCiphGroup">'+authEsc(label)+'</div>'
		for (var n = 0; n < hits.length; n++) {
			o += '<div class="profileCiphOpt" data-name="'+authEsc(hits[n])+'">'+profileCiphMark(hits[n], q)+'</div>'
		}
	}
	group("On now", sets.on)
	group("All cyphers", sets.off)

	if (o === "") o = '<div class="profileCiphNone">No cypher matches that</div>'
	return o
}

function profileCiphPlace() {
	var m = document.getElementById("profileCiphMenu")
	if (m === null || profileCiphInput === null) return
	var r = profileCiphInput.getBoundingClientRect()
	m.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 210)) + "px"
	m.style.width = Math.max(r.width, 200) + "px"

	// open upwards when the box is near the bottom of the window
	var below = window.innerHeight - r.bottom
	if (below < 160 && r.top > below) {
		m.style.top = "auto"
		m.style.bottom = (window.innerHeight - r.top + 2) + "px"
		m.style.maxHeight = Math.min(240, r.top - 8) + "px"
	} else {
		m.style.bottom = "auto"
		m.style.top = (r.bottom + 2) + "px"
		m.style.maxHeight = Math.min(240, below - 8) + "px"
	}
}

function profileCiphOpen(input, term) {
	profileCiphInput = input
	var m = document.getElementById("profileCiphMenu")
	if (m === null) {
		m = document.createElement("div")
		m.id = "profileCiphMenu"
		m.className = "profileCiphMenu"
		document.body.appendChild(m)
	}
	m.innerHTML = profileCiphMenuHtml(term)
	m.scrollTop = 0
	profileCiphPlace()
}

function profileCiphClose() {
	$("#profileCiphMenu").remove()
	profileCiphInput = null
}

function profileCiphMove(dir) {
	var opts = $("#profileCiphMenu .profileCiphOpt")
	if (opts.length === 0) return
	var i = opts.index(opts.filter(".profileCiphOn"))
	i = (i < 0) ? (dir > 0 ? 0 : opts.length - 1) : i + dir
	if (i < 0) i = opts.length - 1
	if (i >= opts.length) i = 0

	opts.removeClass("profileCiphOn")
	var el = opts.eq(i).addClass("profileCiphOn")[0]
	var m = document.getElementById("profileCiphMenu")
	if (m !== null) { // keep the highlighted row inside the scroll box
		if (el.offsetTop < m.scrollTop) m.scrollTop = el.offsetTop
		else if (el.offsetTop + el.offsetHeight > m.scrollTop + m.clientHeight) {
			m.scrollTop = el.offsetTop + el.offsetHeight - m.clientHeight
		}
	}
}

function profileCiphPick(name) {
	if (profileCiphInput === null || !name) return
	profileCiphInput.value = name
	profileCiphInput.setAttribute("data-valid", name)
	profileCiphValRefresh(profileCiphInput)
	profileCiphClose()
}

// Whatever is in the box when it loses focus has to be a real cipher, because
// Submit sends it straight on. An exact name wins, then the first thing the
// text matches, and failing both it goes back to the last good value.
function profileCiphCommit(input) {
	if (!input) return
	var names = profileCiphSets().all
	var v = input.value.trim().toLowerCase()
	var exact = null, first = null
	for (var i = 0; i < names.length; i++) {
		if (names[i].toLowerCase() === v) { exact = names[i]; break }
		if (first === null && v !== "" && names[i].toLowerCase().indexOf(v) > -1) first = names[i]
	}
	var pick = exact || first || input.getAttribute("data-valid") || names[0] || ""
	input.value = pick
	input.setAttribute("data-valid", pick)
	profileCiphValRefresh(input)
}

$(document).ready(function () {
	$(document).on("focus", ".profileCiphInput", function () {
		profileCiphOpen(this, "") // the whole list, so it works as a plain dropdown too
		this.select()             // and typing replaces the current pick
	})
	$(document).on("input", ".profileCiphInput", function () {
		profileCiphOpen(this, this.value)
	})
	$(document).on("keydown", ".profileCiphInput", function (e) {
		var k = e.key
		if (k === "ArrowDown" || k === "Down") {
			e.preventDefault()
			if ($("#profileCiphMenu").length === 0) profileCiphOpen(this, this.value)
			profileCiphMove(1)
		} else if (k === "ArrowUp" || k === "Up") {
			e.preventDefault()
			profileCiphMove(-1)
		} else if (k === "Enter") {
			e.preventDefault()
			var sel = $("#profileCiphMenu .profileCiphOpt.profileCiphOn")
			if (sel.length) profileCiphPick(sel.attr("data-name"))
			else { profileCiphClose(); profileCiphCommit(this) }
		} else if (k === "Escape" || k === "Esc") {
			profileCiphClose()
			profileCiphCommit(this)
		}
	})
	$(document).on("blur", ".profileCiphInput", function () {
		var input = this
		// a click on an option has to land before the menu goes
		setTimeout(function () {
			if (profileCiphInput === input) profileCiphClose()
			profileCiphCommit(input)
		}, 150)
	})
	// mousedown, not click: click arrives after blur has already closed the menu
	$(document).on("mousedown", "#profileCiphMenu .profileCiphOpt", function (e) {
		e.preventDefault() // keep focus in the box
		profileCiphPick($(this).attr("data-name"))
	})
	$(document).on("mouseenter", "#profileCiphMenu .profileCiphOpt", function () {
		$("#profileCiphMenu .profileCiphOpt").removeClass("profileCiphOn")
		$(this).addClass("profileCiphOn")
	})
	// the menu is positioned against the box, so anything that moves the box
	// closes it rather than leaving it floating somewhere wrong
	$(document).on("scroll", ".profileList", profileCiphClose)
	$(window).on("resize", profileCiphClose)
})

// phrase -> why it was refused, so the row can stay red after the re-render
var profileSubmitRejected = {}

function profileSubmit(phrase, rowId) {
	delete profileSubmitRejected[phrase]
	var sel = (rowId !== undefined) ? document.getElementById("ciph_" + rowId) : null
	var cipherName = (sel !== null) ? sel.value : undefined
	submissionSubmit(phrase, cipherName).then(function () {
		profileResetLeaderboardPages()
		displayCalcNotification("Submitted to the leaderboard", 1800)
		renderProfileEntries()
	}).catch(function (err) {
		var msg = err.message || "Could not submit"
		// A refusal is a rule, not a glitch: mark the row red and say why, rather
		// than only flashing a notification that is gone a second later.
		profileSubmitRejected[phrase] = msg
		displayCalcNotification(msg, 2600)
		renderProfileEntries()
	})
}

// ---- confirming a destructive click ------------------------------------
//
// window.confirm() is suppressed in ordinary use - a browser told to stop a
// page opening dialogs returns false immediately without asking - so every
// delete button that leant on it silently did nothing.
//
// The confirmation lives in the page instead: the first click arms the button
// and the second carries it out. Nothing outside this file can switch it off,
// and it behaves the same on a phone.
var profileArmedBtn = null
var profileArmedTimer = null

function profileDisarm() {
	if (profileArmedBtn !== null) {
		profileArmedBtn.innerHTML = profileArmedBtn.dataset.idleLabel || "&#215;"
		if (profileArmedBtn.dataset.idleAriaLabelPresent === "true") {
			profileArmedBtn.setAttribute("aria-label", profileArmedBtn.dataset.idleAriaLabel || "")
		} else {
			profileArmedBtn.removeAttribute("aria-label")
		}
		delete profileArmedBtn.dataset.idleAriaLabel
		delete profileArmedBtn.dataset.idleAriaLabelPresent
		profileArmedBtn.classList.remove("profileArmed")
		profileArmedBtn = null
	}
	clearTimeout(profileArmedTimer)
}

// Returns true when the click should go through.
function profileConfirmClick(btn, label) {
	if (btn === profileArmedBtn) { profileDisarm(); return true }
	profileDisarm()
	profileArmedBtn = btn
	btn.dataset.idleLabel = btn.innerHTML
	btn.dataset.idleAriaLabelPresent = btn.hasAttribute("aria-label") ? "true" : "false"
	btn.dataset.idleAriaLabel = btn.getAttribute("aria-label") || ""
	var confirmLabel = label || "Sure?"
	btn.textContent = confirmLabel
	btn.setAttribute("aria-label", confirmLabel)
	btn.classList.add("profileArmed")
	// disarms itself, so a stray click is never left primed
	profileArmedTimer = setTimeout(profileDisarm, 4000)
	return false
}

// ---- presets ----------------------------------------------------------
//
// A preset is a whole named setup - which cyphers are enabled, their colours,
// any custom cyphers, and the code rain style and settings - saved so it can
// be switched back to in one click.

function renderProfilePresets() {
	var tok = profileRenderSeq
	presetsList().then(function (rows) {
		var o = ''
		// One line at the panel's width. "under a name" went: it ran 10px over,
		// which stranded "open." on a line of its own, and the naming field
		// directly below makes the point anyway.
		o += '<div class="profileNote profileNoteOneLine">&#128190; Saves your cyphers, colours and code rain. &#128260; Loading one replaces what you have open.</div>'

		// A way back to the state the calculator ships in, without needing a
		// preset saved for it. Nothing stored is touched - this only resets what
		// is open.
		o += '<div class="profileDefaultRow">'
		o += '<button class="profileMiniBtn profileDefaultBtn" onclick="profilePresetDefaults(this)" title="Base-4 cyphers and the stock code rain">&#8634; Back to defaults</button>'
		o += '<span class="profileWhen">&#9989; Base-4 and stock rain. Saved presets untouched.</span>'
		o += '</div>'

		o += '<div class="profileSearchRow profilePresetSaveRow">'
		o += '<input type="text" id="presetName" class="profileSearchInput" maxlength="60" placeholder="&#127991; Name this setup&hellip;" onkeydown="if(event.key===\'Enter\'){profilePresetSave();return false}">'
		o += '<button class="profileMiniBtn" onclick="profilePresetSave()" title="Save the current setup under this name">Save</button>'
		o += '</div>'

		if (rows.length === 0) {
			o += '<div class="profileNote">No presets yet. Set the calculator up how you like it, type a name above and press Save.</div>'
			profileBody(o, tok); return
		}

		o += '<div class="profileList">'
		rows.forEach(function (r) {
			o += '<div class="profileRow">'
			o += '<span class="profileRowPhrase" onclick="profilePresetLoad(&quot;'+r.id+'&quot;)" title="Load this preset">'+authEsc(r.name)+'</span>'
			o += '<span class="profileRowActions">'
			o += '<span class="profileWhen">'+new Date(r.updated_at).toLocaleDateString()+'</span>'
			o += '<button class="profileMiniBtn" onclick="profilePresetLoad(&quot;'+r.id+'&quot;)">Load</button>'
			o += '<button class="profileMiniBtn" onclick="profilePresetOverwrite(&quot;'+authEscJs(r.name)+'&quot;)" title="Replace this preset with the current setup">Overwrite</button>'
			o += '<button class="profileMiniBtn profileMiniDanger" onclick="profilePresetDelete(this,&quot;'+r.id+'&quot;)" title="Delete this preset">&#215;</button>'
			o += '</span></div>'
		})
		o += '</div>'
		profileBody(o, tok)
	}).catch(function (err) { profileBody(profileErr(err), tok) })
}

// Restores the calculator to how it arrives on a first visit: the built-in
// base-4 cyphers and the stock code rain. Deliberately not a saved preset -
// there is nothing to lose if it is never saved, and nothing to go stale.
function profilePresetDefaults(btn) {
	if (!profileConfirmClick(btn, "Reset?")) return

	if (typeof enableDefaultCiphers === "function") enableDefaultCiphers()
	if (typeof coderainResetIntensity === "function") coderainResetIntensity()
	if (typeof coderainStyle !== "undefined") {
		coderainStyle = "matrix"
		optMatrixCodeRain = true
		if (typeof toggleCodeRain === "function") toggleCodeRain()
	}
	if (typeof updateTables === "function") updateTables()
	if (typeof wsSyncLastHash !== "undefined") wsSyncLastHash = null // let the sync notice

	displayCalcNotification("Back to the default cyphers and code rain", 2200)
	renderProfilePresets()
}

function profilePresetSave() {
	var box = document.getElementById("presetName")
	var name = (box === null) ? "" : box.value.trim()
	if (name === "") { displayCalcNotification("Give the preset a name", 1800); return }
	presetSave(name).then(function (what) {
		displayCalcNotification(what === "updated" ? "Preset updated" : "Preset saved", 1800)
		renderProfilePresets()
	}).catch(function (err) {
		displayCalcNotification(err.message || "Could not save the preset", 2400)
	})
}

function profilePresetOverwrite(name) {
	presetSave(name).then(function () {
		displayCalcNotification("Preset updated", 1800)
		renderProfilePresets()
	}).catch(function (err) {
		displayCalcNotification(err.message || "Could not save the preset", 2400)
	})
}

// Loading rebuilds the whole calculator, which tears down and redraws the menu
// panel - so the profile panel is reopened afterwards rather than left as a
// stale fragment of the old DOM.
function profilePresetLoad(id) {
	presetLoad(id).then(function (name) {
		displayCalcNotification("Loaded preset: " + name, 2000)
		profileMenuOpened = false
		toggleProfileMenu()
	}).catch(function (err) {
		displayCalcNotification(err.message || "Could not load the preset", 2400)
	})
}

function profilePresetDelete(btn, id) {
	if (!profileConfirmClick(btn)) return
	presetDelete(id).then(renderProfilePresets)
		.catch(function (err) { profileBody(profileErr(err)) })
}

// ---- my submissions ---------------------------------------------------

function renderProfileSubmissions() {
	var tok = profileRenderSeq
	submissionsList(200).then(function (rows) {
		var o = ''
		o += '<div class="profileNote">Phrases you have published. Everyone signed in can see these, along with your display name.</div>'
		if (rows.length === 0) {
			o += '<div class="profileNote">Nothing published yet. Submit a phrase from the Saved Entries tab.</div>'
			profileBody(o, tok); return
		}
		o += '<div class="profileList">'
		rows.forEach(function (r) {
			o += '<div class="profileRow">'
			o += '<span class="profileRowPhrase" onclick="profileUsePhrase(&quot;'+authEscJs(r.phrase)+'&quot;)">'+authEsc(r.phrase)+'</span>'
			o += '<span class="profileRowActions">'
			if (r.cipher) {
				o += '<span class="profileBadge" title="Published under this cypher">'+authEsc(r.cipher)+(r.value !== null && r.value !== undefined ? ' ' + r.value : '')+'</span>'
			}
			o += '<span class="profileWhen">'+new Date(r.created_at).toLocaleDateString()+'</span>'
			o += '<button class="profileMiniBtn profileMiniDanger" onclick="profileWithdraw(&quot;'+r.id+'&quot;)" title="Withdraw this submission">Withdraw</button>'
			o += '</span></div>'
		})
		o += '</div>'
		profileBody(o, tok)
	}).catch(function (err) { profileBody(profileErr(err), tok) })
}

function profileWithdraw(id) {
	submissionWithdraw(id).then(function () {
		profileResetLeaderboardPages()
		displayCalcNotification("Withdrawn from the leaderboard", 1800)
		renderProfileEntries()
	}).catch(function (err) { profileBody(profileErr(err)) })
}

// ---- leaderboard --------------------------------------------------------
//
// Four views behind one toggle: who has published the most (the ranking, the
// original view, about contributors), the New archive, and four phrase
// rankings - one per reaction - each independently switchable among the
// four server-owned orders. "Popular" (combined engagement across all four
// reactions) lives only as a filter option on a contributor's own phrase
// list (profileFilterOptions below), not as a Leaders tab of its own.

var profileLeaderboardView = "ranking" // ranking | new | trending | loved | funny | ccru
var profilePhraseRankMode = "recent"   // recent | az | value | top - shared by the four phrase tabs

// [view id, reaction type, icon, tab label, "top" mode label]
var PHRASE_RANK_TABS = [
	["trending", "like",  "🔥", "Trending", "Hottest"],
	["loved",    "heart", "💚", "Loved",    "Loved"],
	["funny",    "laugh", "😂", "Funny",    "Funny"],
	["ccru",     "ccru",  "📖", "CCRU",     "CCRU"]
]

function profilePhraseRankTab(id) {
	for (var i = 0; i < PHRASE_RANK_TABS.length; i++) if (PHRASE_RANK_TABS[i][0] === id) return PHRASE_RANK_TABS[i]
	return null
}

var profilePageCache = {}
var profileActivePageKey = null
var profilePageRequestSeq = 0

function profileNewPageState(key) {
	return {
		key: key, kind: null, mode: null, reaction: null, userId: null, name: null,
		pageSize: 40, rows: [], seen: {}, cursor: null, snapshot: null,
		total: 0, hasMore: false, phase: "unloaded", error: null,
		generation: 0, request: 0, stale: false, scrollTop: 0,
		announcement: "", lastAdded: [], lastGroup: null, retryReset: false
	}
}

function profilePageState(key) {
	if (!profilePageCache[key]) profilePageCache[key] = profileNewPageState(key)
	return profilePageCache[key]
}

function profileResetLeaderboardPages() {
	Object.keys(profilePageCache).forEach(function (key) { profilePageCache[key].generation++ })
	profilePageCache = {}
	profileActivePageKey = null
	profilePageRequestSeq++
	profileContribOpen = null
	profileContribReactions = {}
	profileReactionOverrides = {}
	profileReactionWriteGeneration++
}

function profileAuthActorChanged() {
	profileResetLeaderboardPages()
	if (profileMenuOpened) renderProfilePanel()
}

function profileRowId(row) {
	return String(row.submission_id || row.id || row.user_id || "")
}

function profileApplyPage(state, page, generation) {
	if (generation !== state.generation) return false
	var incoming = (page && Array.isArray(page.rows)) ? page.rows : []
	state.lastAdded = []
	incoming.forEach(function (row) {
		var id = profileRowId(row)
		if (id === "" || state.seen[id]) return
		state.seen[id] = true
		state.rows.push(row)
		state.lastAdded.push(row)
	})
	state.total = Math.max(0, Number(page && page.total_count) || 0)
	state.cursor = page ? (page.next_cursor || null) : null
	state.snapshot = page ? (page.snapshot_at || state.snapshot) : state.snapshot
	state.hasMore = !!(page && page.has_more && state.cursor)
	state.phase = state.rows.length === 0 ? "empty" : (state.hasMore ? "ready" : "complete")
	state.error = null
	state.stale = false
	return true
}

function profileLeaderboardState() {
	var tab = profilePhraseRankTab(profileLeaderboardView)
	var key, state
	if (tab) {
		key = "reaction:" + tab[1] + ":" + profilePhraseRankMode
		state = profilePageState(key)
		state.kind = "reaction"; state.reaction = tab[1]; state.mode = profilePhraseRankMode; state.pageSize = 40
	} else if (profileLeaderboardView === "new") {
		key = "new"
		state = profilePageState(key)
		state.kind = "new"; state.pageSize = 40
	} else {
		key = "ranking"
		state = profilePageState(key)
		state.kind = "ranking"; state.pageSize = 25
	}
	return state
}

function profileContributorState(userId, name) {
	var key = "contributor:" + userId + ":" + profileContribSort
	var state = profilePageState(key)
	state.kind = "contributor"; state.userId = userId; state.name = name
	state.mode = profileContribSort; state.pageSize = 40
	return state
}

function profilePageFetch(state, cursor) {
	if (state.kind === "ranking") return leaderboardTopPage(cursor, state.pageSize)
	if (state.kind === "new") return newestPhrasesPage(cursor, state.pageSize)
	if (state.kind === "reaction") return phrasesByReactionPage(state.reaction, state.mode, cursor, state.pageSize)
	return contributorPhrasesPage(state.userId, state.mode, cursor, state.pageSize)
}

function profileIngestRowReactions(rows) {
	;(rows || []).forEach(function (row) {
		var id = profileRowId(row)
		if (!row || !row.submission_id) return
		var next = { mine: {} }
		;["heart", "like", "laugh", "ccru"].forEach(function (type) {
			var count = Number(row[type + "_count"]) || 0
			var mine = !!row[type + "_mine"]
			var override = profileReactionOverrides[id] && profileReactionOverrides[id][type]
			if (override && mine !== override.mine) count = Math.max(0, count + (override.mine ? 1 : -1))
			next[type] = count
			next.mine[type] = override ? override.mine : mine
		})
		profileContribReactions[id] = next
	})
}

function profileLoadPage(state, reset) {
	if (!state || state.phase === "loading-first" || state.phase === "loading-more" || state.phase === "refreshing") return
	var refreshing = !!(reset && state.rows.length)
	if (reset) {
		state.generation++
		if (!refreshing) {
			state.rows = []; state.seen = {}; state.cursor = null; state.snapshot = null
			state.total = 0; state.hasMore = false; state.stale = false
			state.lastGroup = null
		}
		state.error = null
	}
	var first = state.rows.length === 0
	var generation = state.generation
	var request = ++profilePageRequestSeq
	var cursor = reset || first ? null : state.cursor
	state.request = request
	state.phase = refreshing ? "refreshing" : (first ? "loading-first" : "loading-more")
	state.retryReset = false
	state.announcement = ""
	if (profilePageVisible(state)) {
		if (first) profileRenderPageState(state)
		else profileRenderPager(state)
	}

	profilePageFetch(state, cursor).then(function (page) {
		if (state.request !== request || state.generation !== generation) return
		if (refreshing) {
			state.rows = []; state.seen = {}; state.cursor = null; state.snapshot = null
			state.total = 0; state.hasMore = false; state.lastGroup = null
		}
		var before = state.rows.length
		if (!profileApplyPage(state, page, generation)) return
		profileIngestRowReactions(state.lastAdded)
		var added = state.rows.length - before
		state.announcement = refreshing
			? "Ranking refreshed; showing " + state.rows.length + " of " + state.total
			: added > 0
			? added + " more " + profilePageNoun(state, added) + " loaded; showing " + state.rows.length + " of " + state.total
			: state.hasMore
				? "No unseen " + profilePageNoun(state, 2) + " on this page; showing " + state.rows.length + " of " + state.total
				: "All " + state.total + " " + profilePageNoun(state, state.total) + " shown"
		if (!profilePageVisible(state)) return
		if (refreshing) profileRenderPageState(state)
		else if (!first && added > 0) {
			try {
				profileAppendPageRows(state, state.lastAdded)
				profileRenderPager(state)
			} catch (renderErr) {
				// The request and state transition succeeded. Rebuild from that complete
				// state rather than disguising a DOM problem as a retryable RPC failure.
				if (typeof console !== "undefined" && console.error) console.error("Leaderboard continuation render failed; rebuilding", renderErr)
				profileRenderPageState(state)
			}
		} else profileRenderPageState(state)
	}, function (err) {
		if (state.request !== request || state.generation !== generation) return
		state.phase = "retry"
		state.error = err
		state.retryReset = !!reset
		state.announcement = refreshing
			? "Could not refresh. The rows already shown are unchanged."
			: "Could not load more. The rows already shown are unchanged."
		if (!profilePageVisible(state)) return
		if (state.rows.length) profileRenderPager(state)
		else profileRenderPageState(state)
	})
}

function profilePageNoun(state, count) {
	var singular = state.kind === "ranking" ? "contributor" : "phrase"
	return singular + (count === 1 ? "" : "s")
}

function profilePageDomKey(state) {
	return state.key.replace(/[^a-zA-Z0-9_-]/g, "-")
}

function profilePageVisible(state) {
	if (!state) return false
	if (state.kind === "contributor") {
		var activeContributorKey = "contributor:" + profileContribOpen + ":" + profileContribSort
		return state.key === activeContributorKey && profilePageCache[state.key] === state && document.getElementById("profileContributor") !== null
	}
	return profileLeaderboardState().key === state.key && profilePageCache[state.key] === state && document.getElementById("profileLeaderboardBody") !== null
}

function profileRememberPageScroll() {
	var state = profilePageCache[profileActivePageKey]
	profileRememberStateScroll(state)
}

function profileRememberStateScroll(state) {
	var scroller = state ? document.getElementById("profilePageScroll-"+profilePageDomKey(state)) : null
	if (state && scroller) state.scrollTop = scroller.scrollTop
}

function profileRestorePageScroll(state) {
	var scroller = document.getElementById("profilePageScroll-"+profilePageDomKey(state))
	if (scroller) scroller.scrollTop = state.scrollTop || 0
}

function profileLoadMoreKey(key, event) {
	if (event) event.preventDefault()
	var state = profilePageCache[key]
	if (!state || state.phase === "loading-first" || state.phase === "loading-more" || state.phase === "refreshing" || state.phase === "complete" || state.phase === "empty") return
	profileActivePageKey = key
	if (state.retryReset || state.stale || state.phase === "stale") {
		profileRememberStateScroll(state)
		profileLoadPage(state, true)
	} else profileLoadPage(state, false)
}

function profilePagerLabel(state) {
	if (state.phase === "loading-first" || state.phase === "loading-more" || state.phase === "refreshing") return "Loading…"
	if (state.phase === "retry") return state.retryReset ? "Retry refresh" : "Retry load " + state.pageSize + " more"
	if (state.stale || state.phase === "stale") return "Refresh ranking"
	if (!state.hasMore) return "All " + state.total + " " + profilePageNoun(state, state.total) + " shown"
	return "Load " + state.pageSize + " more"
}

function profilePagerDisabled(state) {
	return state.phase === "loading-first" || state.phase === "loading-more" || state.phase === "refreshing" || state.phase === "complete" || state.phase === "empty"
}

function profilePagerHtml(state) {
	var disabled = profilePagerDisabled(state)
	var dom = profilePageDomKey(state)
	return '<div class="profilePagePager">'
		+ '<span class="profilePageCount" id="profilePageCount-'+dom+'">Showing '+state.rows.length+' of '+state.total+' '+profilePageNoun(state, state.total)+'</span>'
		+ '<button type="button" class="profilePageMore" id="profilePageMore-'+dom+'" aria-disabled="'+(disabled ? 'true' : 'false')+'" onclick="profileLoadMoreKey(&quot;'+authEscJs(state.key)+'&quot;,event)">'+authEsc(profilePagerLabel(state))+'</button>'
		+ '<span class="profilePageStatus" id="profilePageStatus-'+dom+'" role="status" aria-live="polite">'+authEsc(state.announcement || "")+'</span>'
		+ '</div>'
}

function profileRenderPager(state) {
	var dom = profilePageDomKey(state)
	var count = document.getElementById("profilePageCount-"+dom)
	var button = document.getElementById("profilePageMore-"+dom)
	var status = document.getElementById("profilePageStatus-"+dom)
	if (count) count.textContent = "Showing " + state.rows.length + " of " + state.total + " " + profilePageNoun(state, state.total)
	if (button) {
		button.textContent = profilePagerLabel(state)
		button.setAttribute("aria-disabled", profilePagerDisabled(state) ? "true" : "false")
	}
	if (status) status.textContent = state.announcement || ""
}

function profileFocusedDescendantId(host) {
	var active = document.activeElement
	return host && active && active.id && host.contains(active) ? active.id : null
}

function profileRestoreFocusId(id) {
	if (!id) return
	var node = document.getElementById(id)
	if (!node || typeof node.focus !== "function") return
	try { node.focus({ preventScroll: true }) } catch (e) { node.focus() }
}

function profileSetLeaderboardView(v) {
	profileRememberPageScroll()
	profileLeaderboardView = v
	renderProfileLeaderboard()
}

function profileSetPhraseRankMode(m) {
	profileRememberPageScroll()
	profilePhraseRankMode = m
	renderProfileLeaderboard()
}

// The four ordering options shared by all four phrase-ranking tabs, as one
// centred, connected slider - four fixed-width segments and a thumb that
// slides to whichever is active, rather than left-aligned chips that sized
// to their own text. The original two-state slider clipped because it only
// ever had two segments to split a fixed width between; giving each of the
// four its own quarter (and a shorter "Low→High" label) is what keeps
// this one from doing the same.
function profileRankModesHtml(activeTab) {
	var modes = [
		["recent", "🕒", "Recent"],
		["az", "🔤", "A–Z"],
		["value", "🔢", "Low→High"],
		["top", activeTab[2], activeTab[4]]
	]
	var idx = 0
	for (var i = 0; i < modes.length; i++) if (modes[i][0] === profilePhraseRankMode) idx = i

	var o = '<div class="profileRankModesWrap">'
	o += '<div class="profileRankModes4" role="group" aria-label="Order by">'
	o += '<span class="profileRankModes4Thumb" style="transform:translateX('+(idx * 100)+'%)"></span>'
	modes.forEach(function (m) {
		var on = m[0] === profilePhraseRankMode
		o += '<button type="button" class="profileRankModes4Opt'+(on ? ' profileRankModes4OptOn' : '')+'" aria-label="Order by '+m[2]+(on ? ', active' : '')+'" aria-pressed="'+(on ? 'true' : 'false')+'" onclick="profileSetPhraseRankMode(&quot;'+m[0]+'&quot;)">'
		o += m[1]+' '+m[2]+'</button>'
	})
	o += '</div></div>'
	return o
}

function renderProfileLeaderboard() {
	// Switching category (Leaderboard/New/Trending/.../CCRU) or ranking mode
	// (Recent/A-Z/Low to High/top) does not go through profileSetTab, which
	// is the only other place profileRenderSeq bumps - without this, a fetch
	// from a tab you have already switched away from could still win the
	// race and paint stale data into the one you are looking at now.
	profileRenderSeq++
	var tok = profileRenderSeq
	var o = '<div class="profileViewToggle" role="group" aria-label="Leaderboard view">'
	o += '<button type="button" class="profileMiniBtn'+(profileLeaderboardView === "ranking" ? ' profileMiniBtnOn' : '')+'" aria-pressed="'+(profileLeaderboardView === "ranking" ? 'true' : 'false')+'" onclick="profileSetLeaderboardView(&quot;ranking&quot;)">&#127942; Leaderboard</button>'
	o += '<button type="button" class="profileMiniBtn'+(profileLeaderboardView === "new" ? ' profileMiniBtnOn' : '')+'" aria-pressed="'+(profileLeaderboardView === "new" ? 'true' : 'false')+'" onclick="profileSetLeaderboardView(&quot;new&quot;)">&#127381; New</button>'
	PHRASE_RANK_TABS.forEach(function (t) {
		o += '<button type="button" class="profileMiniBtn'+(profileLeaderboardView === t[0] ? ' profileMiniBtnOn' : '')+'" aria-pressed="'+(profileLeaderboardView === t[0] ? 'true' : 'false')+'" onclick="profileSetLeaderboardView(&quot;'+t[0]+'&quot;)">'+t[2]+' '+t[3]+'</button>'
	})
	o += '</div>'

	var activeTab = profilePhraseRankTab(profileLeaderboardView)
	if (activeTab) o += profileRankModesHtml(activeTab)

	o += '<div id="profileLeaderboardBody"></div>'
	profileBody(o, tok)
	var state = profileLeaderboardState()
	profileActivePageKey = state.key
	profileIngestRowReactions(state.rows)
	if (state.phase === "unloaded") profileLoadPage(state, true)
	else profileRenderPageState(state)
}

function profileRankingRowHtml(r) {
	var av = r.avatar
		? '<img class="profileLbAvatar" src="'+authEsc(r.avatar)+'" alt="">'
		: '<span class="profileLbAvatar profileLbFallback">'+authEsc(String(r.display_name).charAt(0).toUpperCase())+'</span>'
	var rank = Number(r.rank) || 0
	var podium = (rank > 0 && rank < 4 && Number(r.submissions) > 0) ? ' frPodium' + rank : ''
	var medal = ['&#129351;', '&#129352;', '&#129353;'][rank - 1] || rank
	var o = '<div class="profileRow profileLbRow'+podium+'" data-page-row="'+r.user_id+'" data-uid="'+r.user_id+'" onclick="profileShowContributor(&quot;'+r.user_id+'&quot;, &quot;'+authEscJs(r.display_name)+'&quot;)">'
	o += '<span class="profileLbRank">'+medal+'</span>'+av
	o += '<span class="profileRowPhrase">'+authEsc(r.display_name)+frAdminBadge(r.user_id)+'</span>'
	o += '<span class="profileRowActions"><span class="profileBadge">'+r.submissions+'</span></span></div>'
	return o
}

function profilePageRowHtml(state, row) {
	if (state.kind === "ranking") return profileRankingRowHtml(row)
	var sub
	if (state.kind === "new") sub = 'by '+authEsc(row.contributor_name)+' &middot; '+frWhen(row.created_at)
	else if (state.kind === "reaction") sub = 'by '+authEsc(row.contributor_name)+' &middot; '+frWhen(row.last_reacted_at)
	else sub = 'Published '+frWhen(row.created_at)
	return profilePhraseRowHtml({
		id: row.submission_id || row.id, phrase: row.phrase, cipher: row.cipher, value: row.value,
		sub: sub, rank: state.kind === "reaction" && state.mode === "top" ? row.rank : null
	})
}

function profilePageRowsHtml(state, rows, resetGroups) {
	var o = ''
	if (resetGroups) state.lastGroup = null
	;(rows || []).forEach(function (row) {
		if (state.kind === "contributor") {
			var g = profileContribGroupOf(row)
			if (g !== null && g !== state.lastGroup) {
				o += '<div class="phraseListGroup" data-page-group="'+authEsc(g)+'">'+authEsc(g)+'</div>'
				state.lastGroup = g
			}
		}
		o += profilePageRowHtml(state, row)
	})
	return o
}

function profileAppendPageRows(state, rows) {
	var list = document.getElementById("profilePageList-"+profilePageDomKey(state))
	if (!list || !rows || !rows.length) return
	var holder = document.createElement("div")
	holder.innerHTML = profilePageRowsHtml(state, rows, false)
	// These nodes are newly parsed and detached. moveBefore() deliberately
	// rejects a detached-to-connected transfer; ordinary insertion is correct
	// because there is no pre-existing focus, animation or iframe state to keep.
	while (holder.firstChild) list.insertBefore(holder.firstChild, null)
}

function profileRenderPageState(state) {
	var host = state.kind === "contributor"
		? document.getElementById("profileContributor")
		: document.getElementById("profileLeaderboardBody")
	if (host === null) return
	var focusId = profileFocusedDescendantId(host)
	var o = ''
	if (state.kind === "ranking") o += '<div class="profileNote">Ranked by phrases published &mdash; names only, never email.</div>'
	else if (state.kind === "new") o += '<div class="profileNote">Community support can nominate a phrase for database review. The author\'s own reactions do not count; an admin makes the final decision.</div>'
	else if (state.kind === "reaction") o += '<div class="profileNote">React with 🔥 💚 😂 or 📖 to nominate a phrase for the database. An admin makes the final decision.</div>'

	if (state.kind === "contributor") o += profileContributorHeadingHtml(state)
	if (state.phase === "loading-first") {
		o += '<div class="profileLoading">Loading…</div>'
		host.innerHTML = state.kind === "contributor" ? '<div class="profileContribBox">'+o+'</div>' : o
		profileRestoreFocusId(focusId)
		return
	}
	if (state.phase === "retry" && state.rows.length === 0) o += profileErr(state.error)

	if (state.rows.length === 0 && state.phase !== "retry") {
		if (state.kind === "ranking") o += '<div class="profileNote">Nobody has published a phrase yet. Be the first.</div>'
		else if (state.kind === "new") o += '<div class="profileNote">Nobody has published a phrase yet. Be the first, over on Saved.</div>'
		else if (state.kind === "reaction") {
			var tab = profilePhraseRankTab(profileLeaderboardView)
			o += '<div class="profileNote">'+PHRASE_RANK_EMPTY[tab ? tab[0] : "trending"]+'</div>'
		} else o += '<div class="profileNote">Nothing to show.</div>'
	}

	var listClass = state.kind === "contributor" ? 'phraseList phraseListBoxed' : (state.kind === "ranking" ? 'profileList' : 'phraseList')
	var scrollClass = (state.kind === "new" || state.kind === "contributor") ? 'phraseListScroll' : 'profilePageSurface'
	var dom = profilePageDomKey(state)
	o += '<div id="profilePageScroll-'+dom+'" class="'+scrollClass+'"><div id="profilePageList-'+dom+'" class="'+listClass+'">'
	o += profilePageRowsHtml(state, state.rows, true)
	o += '</div></div>'
	if (state.kind === "ranking") o += '<div id="profileContributor"></div>'
	o += profilePagerHtml(state)
	host.innerHTML = state.kind === "contributor" ? '<div class="profileContribBox">'+o+'</div>' : o
	profileRestorePageScroll(state)
	profileRestoreFocusId(focusId)
	profileMarkOpenContributor()
	if (state.kind === "ranking" && profileContribOpen !== null) {
		profileRenderContributorList()
	}
}

var PHRASE_RANK_EMPTY = {
	trending: 'Nothing is trending yet. Be the first to react with 🔥.',
	loved:    'Nothing has been loved yet. Be the first to react with 💚.',
	funny:    'Nothing has been marked funny yet. Be the first to react with 😂.',
	ccru:     'No CCRU phrases have been nominated yet. Be the first to react with 📖.'
}

// Whose submissions are showing, so the same name can close them again.
var profileContribOpen = null

// submission id -> {heart, like, laugh, mine} - fetched once when a
// contributor's list opens, patched in place as reactions are toggled
var profileContribReactions = {}

// A page snapshot may finish after this member has already changed a reaction
// in another view. Keep the member's confirmed/optimistic held state as a
// local overlay, and merge it into later snapshot rows rather than allowing a
// stale page to decide whether the next click is an add or a removal.
var profileReactionOverrides = {}

// One write at a time per phrase/reaction pair. The button can still be
// toggled again immediately; desired records the last click and the drain
// sends only the operation needed after the current request settles. This
// makes last user intent, rather than network completion order, own the row.
var profileReactionWrites = {}
var profileReactionWriteGeneration = 0

// Kept outside the render so it survives a re-render, and so opening a second
// contributor keeps the order you were reading in.
var profileContribSort = "recent"

// SORT: three bidirectional toggles. Clicking one that is not active starts
// it at its "forward" direction; clicking the one already active flips it -
// so a second click on the same control reverses it instead of doing
// nothing, and there is never more than one sort criterion in effect.
var profileSortToggles = [
	{ fwd: "recent",   rev: "oldest",
	  iconFwd: "\uD83C\uDD95", iconRev: "\uD83D\uDCDC", labelFwd: "Recent",     labelRev: "Oldest",
	  titleFwd: "Most recently published first", titleRev: "Oldest first" },
	{ fwd: "valueAsc", rev: "valueDesc",
	  iconFwd: "\uD83D\uDD22", iconRev: "\uD83D\uDD22", labelFwd: "Value \u2191", labelRev: "Value \u2193",
	  titleFwd: "Value, low to high", titleRev: "Value, high to low" },
	{ fwd: "az",       rev: "za",
	  iconFwd: "\uD83D\uDD24", iconRev: "\uD83D\uDD24", labelFwd: "A\u2013Z",     labelRev: "Z\u2013A",
	  titleFwd: "Alphabetical A to Z", titleRev: "Alphabetical Z to A" }
]

// SORT's other two options - one-directional rankings, same as the FILTER
// buttons below, but general enough (cypher, combined engagement) to read as
// sorting rather than filtering by a specific reaction.
// FILTER: one-directional ranking buttons, with no reverse - cypher and
// combined popularity, then one entry per reaction. Loved/Trending
// News/Funny/CCRU are the same reactions Leaders' four phrase tabs rank by -
// same words in both places on purpose.
var profileFilterOptions = [
	["cipher",    "\uD83C\uDFAF", "Cypher",       "Grouped by cypher"],
	["popular",   "\u2B50", "Popular",      "Combined engagement across all four reactions"],
	["evergreen", "\uD83D\uDC9A", "Loved",        "Most loved reactions first"],
	["trending",  "\uD83D\uDD25", "Trending News","Most trending-news reactions first"],
	["funny",     "\uD83D\uDE02", "Funny",        "Most funny reactions first"],
	["ccru",      "\uD83D\uDCD6", "CCRU",         "Most CCRU reactions first"]
]

function profileSetContribSort(v) {
	if (profileContribOpen !== null) profileRememberStateScroll(profileContributorState(profileContribOpen, profileContribName))
	profileContribSort = v
	if (profileContribOpen !== null) {
		var state = profileContributorState(profileContribOpen, profileContribName)
		profileActivePageKey = state.key
		if (state.phase === "unloaded") profileLoadPage(state, true)
		else profileRenderPageState(state)
	}
}

function profileSortToggleHtml(t) {
	var active = (profileContribSort === t.fwd) ? "fwd" : (profileContribSort === t.rev ? "rev" : null)
	var showing = (active === "rev") ? "rev" : "fwd" // preview the default direction until this axis is the active one
	var icon  = showing === "fwd" ? t.iconFwd  : t.iconRev
	var label = showing === "fwd" ? t.labelFwd : t.labelRev
	var title = showing === "fwd" ? t.titleFwd : t.titleRev
	var next  = active === null ? t.fwd : (active === "fwd" ? t.rev : t.fwd)
	var o = '<button type="button" id="profileContribSort-'+t.fwd+'" class="profileSortChip'+(active !== null ? ' profileSortChipOn' : '')+'" '
	o += 'title="'+title+'" aria-label="Sort by '+label+(active !== null ? ', active' : '')+'" '
	o += 'aria-pressed="'+(active !== null ? 'true' : 'false')+'" '
	o += 'onclick="profileSetContribSort(&quot;'+next+'&quot;)">'+icon+' '+label+'</button>'
	return o
}

// A one-directional ranking chip - shared by SORT's cypher/popular and every
// FILTER button, both [id, icon, label, title].
function profileSortOptionHtml(opt) {
	var on = (profileContribSort === opt[0]) ? ' profileSortChipOn' : ''
	var o = '<button type="button" id="profileContribSort-'+opt[0]+'" class="profileSortChip'+on+'" title="'+opt[3]+'" aria-label="'+opt[2]+(on ? ', active' : '')+'" aria-pressed="'+(on ? 'true' : 'false')+'" onclick="profileSetContribSort(&quot;'+opt[0]+'&quot;)">'
	o += opt[1]+' '+opt[2]+'</button>'
	return o
}

// A phrase published without a value - the cypher was removed, or it is a
// wheel cypher with nothing to add up - has no place on a number line, so
// those go last either way round rather than counting as zero or as huge.
function profileContribValue(r) {
	return (r.value === null || r.value === undefined) ? null : Number(r.value)
}

// The heading a chip sits under, or null when grouping would only add noise.
function profileContribGroupOf(r) {
	if (profileContribSort === "cipher") {
		return r.cipher || "No cypher recorded"
	}
	if (profileContribSort === "valueAsc" || profileContribSort === "valueDesc") {
		var v = profileContribValue(r)
		return (v === null) ? "No value" : String(v)
	}
	return null
}

// remembered so the sort toggle can reopen the same person
var profileContribName = ""

// The colour the calculator already gives this cipher, so a leaderboard entry
// and the column it came from read as the same thing.
function profileCipherColor(name) {
	if (!name || typeof cipherList === "undefined") return null
	for (var i = 0; i < cipherList.length; i++) {
		if (cipherList[i].cipherName === name) {
			return 'hsl('+cipherList[i].H+' '+cipherList[i].S+'% '+cipherList[i].L+'%)'
		}
	}
	return null // a cipher that has since been renamed or removed
}

function profileMarkOpenContributor() {
	$(".profileLbRow").each(function () {
		$(this).toggleClass("profileLbOpen", $(this).attr("data-uid") === profileContribOpen)
	})
}

function profileShowContributor(userId, name) {
	var host = document.getElementById("profileContributor")
	if (host === null) return

	// A name is a switch, not a radio button: clicking the one already open
	// closes it. It used to take opening somebody else to get rid of a list,
	// which left no way to put the leaderboard back the way you found it.
	if (profileContribOpen === userId) {
		var closing = profileContributorState(userId, profileContribName)
		profileRememberStateScroll(closing)
		closing.generation++
		closing.request = ++profilePageRequestSeq
		closing.phase = closing.rows.length === 0 ? "unloaded" : (closing.hasMore ? "ready" : "complete")
		profileContribOpen = null
		profileActivePageKey = profileLeaderboardState().key
		profileMarkOpenContributor()
		host.innerHTML = ""
		return
	}

	profileContribOpen = userId
	profileContribName = name
	// The cache is deliberately bounded to the contributor currently open.
	Object.keys(profilePageCache).forEach(function (key) {
		if (key.indexOf("contributor:") === 0 && key.indexOf("contributor:"+userId+":") !== 0) {
			profilePageCache[key].generation++
			profilePageCache[key].request = ++profilePageRequestSeq
			delete profilePageCache[key]
		}
	})
	profileMarkOpenContributor()
	var state = profileContributorState(userId, name)
	profileActivePageKey = state.key
	profileIngestRowReactions(state.rows)
	if (state.phase === "unloaded") profileLoadPage(state, true)
	else profileRenderPageState(state)
}

function profileRenderContributorList() {
	var host = document.getElementById("profileContributor")
	if (host === null || profileContribOpen === null) return
	var state = profileContributorState(profileContribOpen, profileContribName)
	profileIngestRowReactions(state.rows)
	profileRenderPageState(state)
}

function profileContributorHeadingHtml(state) {
	var o = '<div class="profileContribTitle">Published by '+authEsc(state.name || profileContribName)+'</div>'
	o += '<div class="profileContribSort">'
	o += '<div class="profileSortGroup"><span class="profileSortGroupLabel">Sort</span><div class="profileSortChips">'
	profileSortToggles.forEach(function (t) { o += profileSortToggleHtml(t) })
	o += '</div></div><div class="profileSortGroup"><span class="profileSortGroupLabel">Filter</span>'
	o += '<div class="profileSortChips profileFilterChips">'
	profileFilterOptions.forEach(function (opt) { o += profileSortOptionHtml(opt) })
	o += '</div></div></div>'
	return o
}

// The four reactions, and only these four - one shared table so the icon,
// colour class and explanation stay identical everywhere they are read from
// (row reaction strips, Leaders' four tabs, empty states, the admin queue,
// notifications). Keyed by the reaction table's own values (unchanged - see
// the 20260820030000 and 20260820040000 migrations), which is not the same
// thing as the label a member sees: heart reads as Loved, like as Trending
// News, laugh as Funny, ccru as CCRU. A member may hold any combination of
// the four on one phrase - each toggles independently (profileToggleReaction).
var REACTION_KINDS = {
	heart: { icon: "💚", label: "Loved",        cls: "profileReactHeart", desc: "Loved — evergreen, timeless or permanently valuable content" },
	like:  { icon: "🔥", label: "Trending News", cls: "profileReactFire",  desc: "Trending News — topical or time-sensitive news" },
	laugh: { icon: "😂", label: "Funny",         cls: "profileReactLaugh", desc: "Funny — amusing content" },
	ccru:  { icon: "📖", label: "CCRU",          cls: "profileReactCcru",  desc: "CCRU, hyperstition, the Numogram, accelerationism or related material" }
}
// Short hover/aria labels for the reaction strip itself - deliberately not
// REACTION_KINDS.label above, which stays "Loved"/"Trending News"/etc for
// notification text (frNotifText, calc/friends-tab.js) and the Leaders tab
// names. This is only what a button's own tooltip says.
var REACTION_TOOLTIP = { heart: "Love", like: "News", laugh: "Funny", ccru: "CCRU" }
var REACTION_ORDER = ["like", "heart", "laugh", "ccru"]

// toggleFn names the global function each button's onclick calls - defaults
// to profileToggleReaction (phrase reactions) so every existing call site is
// unaffected; forum-tab.js passes "forumToggleReaction" to reuse this same
// component (buttons, TOTAL badge, mine/lit states, everything) for message
// reactions against a completely different backend table.
//
// showTotal defaults to true (Leaders keeps the TOTAL badge, which is the
// only place a member sees the sum before opening a single button's own
// count). Forum passes false: a message bubble already shows every
// button's own number right on the button, so a separate "how many, total"
// badge next to them is redundant there in a way it is not on a Leaders
// row, where the four buttons are muted/dim until lit and the total is
// often the only number visible at a glance.
function profileChipReactionsHtml(id, toggleFn, showTotal) {
	var c = profileContribReactions[id] || { heart: 0, like: 0, laugh: 0, ccru: 0, mine: {} }
	var total = (c.heart || 0) + (c.like || 0) + (c.laugh || 0) + (c.ccru || 0)
	var o = '<span class="profileChipReact" id="profileReact-'+id+'" onclick="event.stopPropagation()">'
	if (total > 0 && showTotal !== false) {
		// A plain count, not a 5th reaction pill - no emoji, no click, nothing
		// that could read as "the same thing as the button below it but
		// bigger". profileReactMine (below) is the only thing allowed to look
		// like "you did this"; this only ever says how many, total, everyone.
		// Same size type as the per-button counts (.profileReactCount) - a
		// small dark chip sets it apart, not an oversized label/number.
		o += '<span class="profileReactTotal" title="' + total + ' reactions in total" aria-label="Total reactions: ' + total + '">' + total + '</span>'
		o += '<span class="profileReactDivider" aria-hidden="true"></span>'
	}
	REACTION_ORDER.forEach(function (type) { o += profileReactBtn(id, type, c[type] || 0, !!(c.mine && c.mine[type]), toggleFn) })
	o += '</span>'
	return o
}

// "Lit" (count > 0, from anyone) and "mine" (the signed-in member's own
// reaction) are now two visually distinct things rather than one colour
// with a ring on top: lit-but-not-mine stays neutral/dim - a count is
// information, not a claim that you put it there - and only "mine" goes
// bright green, the one consistent "you picked this" signal regardless of
// which of the four reactions it is. A logged-out visitor's "mine" is
// always false for everything, so every button reads neutral to them.
function profileReactBtn(id, type, count, mine, toggleFn) {
	var k = REACTION_KINDS[type]
	var short = REACTION_TOOLTIP[type]
	var cls = 'profileReactBtn ' + k.cls + (count > 0 ? ' profileReactLit' : '') + (mine ? ' profileReactMine' : '')
	var title = mine ? 'You reacted: ' + short : short
	var aria = short + (count > 0 ? ', ' + count + (count === 1 ? ' reaction' : ' reactions') : '') + (mine ? ' — you reacted' : '')
	var fn = toggleFn || "profileToggleReaction"
	var o = '<button class="'+cls+'" id="profileReactBtn-'+id+'-'+type+'" '
	o += 'onclick="'+fn+'(&quot;'+id+'&quot;,&quot;'+type+'&quot;)" title="'+authEsc(title)+'" aria-label="'+authEsc(aria)+'" aria-pressed="'+(mine ? 'true' : 'false')+'">'
	o += k.icon
	if (mine) o += '<span class="profileReactMineCheck" aria-hidden="true">&#10003;</span>'
	if (count > 0) o += '<span class="profileReactCount">'+count+'</span>'
	o += '</button>'
	return o
}

// A one-off pulse the moment a reaction turns on, on top of the standing
// .profileReactLit glow already gives it - same restart trick as
// .findMatchesFlash (calc/styles.css): remove, force reflow, re-add, so a
// second reaction right after the first still gets its own pulse.
function profileFlashReaction(id, type) {
	var btn = document.getElementById("profileReactBtn-"+id+"-"+type)
	if (btn === null) return
	btn.classList.remove("profileReactFlash")
	void btn.offsetWidth
	btn.classList.add("profileReactFlash")
	setTimeout(function () { btn.classList.remove("profileReactFlash") }, 650)
}

// Flips immediately (optimistic, same idea as frToggleSwitch), saves in the
// background, and puts the count back if that fails - a reaction should never
// visibly lag behind the click that made it. Independent per type: turning
// CCRU on or off never touches Loved/Trending News/Funny on the same phrase.
function profileToggleReaction(id, type) {
	var c = profileContribReactions[id] || { heart: 0, like: 0, laugh: 0, ccru: 0, mine: {} }
	if (!c.mine) c.mine = {}
	var was = !!c.mine[type]
	var now = !was
	profileApplyLocalReaction(id, type, now, true)
	profileQueueReactionWrite(id, type, now, was)
}

function profileApplyLocalReaction(id, type, mine, flash) {
	var c = profileContribReactions[id] || { heart: 0, like: 0, laugh: 0, ccru: 0, mine: {} }
	if (!c.mine) c.mine = {}
	var was = !!c.mine[type]
	if (was !== mine) c[type] = Math.max(0, (c[type] || 0) + (mine ? 1 : -1))
	c.mine[type] = mine
	profileContribReactions[id] = c
	if (!profileReactionOverrides[id]) profileReactionOverrides[id] = {}
	profileReactionOverrides[id][type] = { mine: mine }
	profilePatchCachedReaction(id, type, c[type], mine)
	profileRedrawChipReactions(id)
	if (mine && flash) profileFlashReaction(id, type)
}

function profileQueueReactionWrite(id, type, desired, confirmed) {
	if (!profileReactionWrites[id]) profileReactionWrites[id] = {}
	var write = profileReactionWrites[id][type]
	var actorId = (typeof authUser !== "undefined" && authUser !== null) ? String(authUser.id) : ""
	if (!write || write.actorId !== actorId) {
		write = {
			desired: !!desired, confirmed: !!confirmed, running: false, sent: null,
			generation: profileReactionWriteGeneration, actorId: actorId
		}
		profileReactionWrites[id][type] = write
	} else {
		write.desired = !!desired
		write.generation = profileReactionWriteGeneration
	}
	profileDrainReactionWrite(id, type, write)
}

function profileDrainReactionWrite(id, type, write) {
	if (write.running) return
	if (write.desired === write.confirmed) {
		profileForgetReactionWrite(id, type, write)
		return
	}
	var currentActor = (typeof authUser !== "undefined" && authUser !== null) ? String(authUser.id) : ""
	if (currentActor === "" || currentActor !== write.actorId) {
		profileForgetReactionWrite(id, type, write)
		return
	}
	var sent = write.desired
	write.running = true
	write.sent = sent
	var call = sent ? phraseReact(id, type) : phraseUnreact(id, type)
	call.then(function () {
		write.running = false
		write.confirmed = sent
		if (!sent) profileMarkReactionCachesStale(type, id)
		profileDrainReactionWrite(id, type, write)
	}).catch(function (err) {
		write.running = false
		if (write.desired === sent) {
			write.desired = write.confirmed
			var catchActor = (typeof authUser !== "undefined" && authUser !== null) ? String(authUser.id) : ""
			if (write.generation === profileReactionWriteGeneration && catchActor === write.actorId) {
				profileApplyLocalReaction(id, type, write.confirmed, false)
				displayCalcNotification(err.message || "Could not react", 2400)
			}
		}
		profileDrainReactionWrite(id, type, write)
	})
}

function profileForgetReactionWrite(id, type, write) {
	if (!profileReactionWrites[id] || profileReactionWrites[id][type] !== write) return
	delete profileReactionWrites[id][type]
	if (Object.keys(profileReactionWrites[id]).length === 0) delete profileReactionWrites[id]
}

function profilePatchCachedReaction(id, type, count, mine) {
	Object.keys(profilePageCache).forEach(function (key) {
		profilePageCache[key].rows.forEach(function (row) {
			if (profileRowId(row) !== String(id)) return
			row[type + "_count"] = count
			row[type + "_mine"] = mine
		})
	})
}

function profileCachedReactionOwner(id) {
	var owner = null
	Object.keys(profilePageCache).some(function (key) {
		return profilePageCache[key].rows.some(function (row) {
			if (profileRowId(row) !== String(id)) return false
			if (row.user_id) owner = String(row.user_id)
			return owner !== null
		})
	})
	return owner
}

function profileMarkReactionCachesStale(type, id) {
	var contributorMode = { heart: "evergreen", like: "trending", laugh: "funny", ccru: "ccru" }[type]
	var owner = profileCachedReactionOwner(id)
	Object.keys(profilePageCache).forEach(function (key) {
		var state = profilePageCache[key]
		var affected = state.kind === "reaction" && state.reaction === type
		if (state.kind === "contributor" && owner !== null && String(state.userId) === owner) {
			affected = affected || state.mode === "popular" || state.mode === contributorMode
		}
		if (!affected || state.phase === "unloaded") return
		state.stale = true
		state.phase = "stale"
		state.announcement = "Ranking changed. Refresh before loading more."
		if (profilePageVisible(state)) profileRenderPager(state)
	})
}

function profileRedrawChipReactions(id, toggleFn, showTotal) {
	var el = document.getElementById("profileReact-"+id)
	if (el === null) return
	var c = profileContribReactions[id] || { heart: 0, like: 0, laugh: 0, ccru: 0, mine: {} }
	var total = (c.heart || 0) + (c.like || 0) + (c.laugh || 0) + (c.ccru || 0)
	var totalEl = el.querySelector(".profileReactTotal")
	var divider = el.querySelector(".profileReactDivider")
	if (showTotal !== false && total > 0) {
		if (!totalEl) {
			totalEl = document.createElement("span")
			totalEl.className = "profileReactTotal"
			el.insertBefore(totalEl, el.firstChild)
		}
		totalEl.textContent = String(total)
		totalEl.title = total + " reactions in total"
		totalEl.setAttribute("aria-label", "Total reactions: " + total)
		if (!divider) {
			divider = document.createElement("span")
			divider.className = "profileReactDivider"
			divider.setAttribute("aria-hidden", "true")
			el.insertBefore(divider, totalEl.nextSibling)
		}
	} else {
		if (totalEl) totalEl.remove()
		if (divider) divider.remove()
	}
	REACTION_ORDER.forEach(function (type) {
		var btn = document.getElementById("profileReactBtn-"+id+"-"+type)
		if (!btn) return
		var count = c[type] || 0
		var mine = !!(c.mine && c.mine[type])
		var k = REACTION_KINDS[type]
		var short = REACTION_TOOLTIP[type]
		btn.className = 'profileReactBtn ' + k.cls + (count > 0 ? ' profileReactLit' : '') + (mine ? ' profileReactMine' : '')
		btn.title = mine ? 'You reacted: ' + short : short
		btn.setAttribute("aria-label", short + (count > 0 ? ', ' + count + (count === 1 ? ' reaction' : ' reactions') : '') + (mine ? ' — you reacted' : ''))
		btn.setAttribute("aria-pressed", mine ? "true" : "false")
		var check = btn.querySelector(".profileReactMineCheck")
		if (mine && !check) {
			check = document.createElement("span"); check.className = "profileReactMineCheck"
			check.setAttribute("aria-hidden", "true"); check.innerHTML = "&#10003;"; btn.appendChild(check)
		} else if (!mine && check) check.remove()
		var countEl = btn.querySelector(".profileReactCount")
		if (count > 0 && !countEl) {
			countEl = document.createElement("span"); countEl.className = "profileReactCount"; btn.appendChild(countEl)
		}
		if (countEl) {
			if (count > 0) countEl.textContent = String(count)
			else countEl.remove()
		}
	})
}

// One row in the published-phrases scrolling list - shared by a
// contributor's own list (profileRenderContributorList) and Leaders' four
// phrase-ranking views, so a reaction cast in
// either place is the exact same button reading the exact same counts.
// Phrase/cypher/value/publisher sit on the left (top, on mobile - see
// .phraseRow's mobile rule), the four reactions on the right (below, on
// mobile). opts: id, phrase, cipher, value, sub (publisher/time HTML, or
// null), rank (an all-time position number, or null).
function profilePhraseRowHtml(opts) {
	var hasVal = (opts.value !== null && opts.value !== undefined)
	// authEscJs, not authEsc: this text lands inside a JS string literal
	// inside an onclick="..." attribute, and opts.phrase is another
	// member's published phrase - real user-controlled content, not a
	// uuid or enum. See authEscJs's own comment (auth/auth-ui.js) for why
	// plain authEsc is not enough there.
	var arg = function (s) { return authEscJs(String(s)) }
	var o = '<div class="phraseRow" data-page-row="'+authEsc(String(opts.id))+'" data-submission-id="'+authEsc(String(opts.id))+'" onclick="profileUsePhrase(&quot;'+arg(opts.phrase)+'&quot;, true, &quot;'+arg(opts.cipher || "")+'&quot;)" title="Send to the calculator">'
	o += '<div class="phraseRowMain">'
	o += '<div class="phraseRowTop">'
	if (opts.rank) o += '<span class="phraseRowRank">#'+opts.rank+'</span>'
	o += '<span class="phraseRowText">'+authEsc(opts.phrase)+'</span>'
	o += '</div>'
	if (opts.cipher) {
		var col = profileCipherColor(opts.cipher)
		o += '<div class="phraseRowMeta"'+(col ? ' style="color:'+col+'"' : '')+'>'
		o += authEsc(opts.cipher)
		if (hasVal) o += ' <span class="phraseRowVal">'+authEsc(String(opts.value))+'</span>'
		o += '</div>'
	}
	if (opts.sub) o += '<div class="phraseRowSub">'+opts.sub+'</div>'
	o += '</div>'
	o += '<div class="phraseRowReactions">'
	// Used to lead with a highlight pill for whichever reaction a Leaders
	// tab ranks by (e.g. a 💚 count ahead of the strip on the Loved tab) -
	// dropped once profileChipReactionsHtml grew its own TOTAL badge, which
	// sat right next to it showing the same number a different way. The tab
	// you're already on (Trending/Loved/Funny/CCRU) still says what it's
	// ranked by; TOTAL is now the only "how many, at a glance" pill on the row.
	o += profileChipReactionsHtml(opts.id)
	o += '</div>'
	o += '</div>'
	return o
}

// ---- profile ------------------------------------------------------------
//
// Your own public profile: the card other people get, with the editing under
// it. A preview built from its own code would drift from the real thing, and
// seeing what they see is the entire point. Back under Social as its fourth
// section (Chats/Discover/Friends/Profile), after Friends - renders into
// the Social section's own #frBody via frBody(), same as Chats/Discover/
// Friends, rather than the top-level #profileBody.

function renderProfileProfileTab() {
	var tok = profileRenderSeq
	frBody('<div class="profileLoading">Loading…</div>', tok)
	Promise.all([
		friendsProfile(authUser.id),
		friendsPrivacyGet(),
		friendsRoleOptions()
	]).then(function (all) {
		var p = all[0], s = all[1], roleOpts = all[2]
		var o = ''

		o += '<div class="frPrivHead">&#128065; How others see you</div>'
		if (p === null) {
			o += '<div class="profileNote profileWarn">Your profile is hidden, so nobody can see it. Turn <b>My profile</b> back on under Account.</div>'
		} else {
			o += '<div class="frProfilePreview">' + frProfileBodyHtml(p) + '</div>'
		}

		o += '<div class="frPrivHead">&#127917; What are you into?</div>'
		o += '<div class="profileNote">Pick up to five. They show on your profile.</div>'
		o += '<div class="frRoleGrid">'
		var mine = (s.roles || [])
		for (var i = 0; i < roleOpts.length; i++) {
			var r = roleOpts[i]
			var on = mine.indexOf(r.key) > -1
			o += '<button class="frRole' + (on ? ' frRoleOn' : '') + '" onclick="frToggleRole(&quot;' + r.key + '&quot;)">'
			o += r.emoji + ' ' + authEsc(r.label) + '</button>'
		}
		o += '</div>'

		o += '<div class="frPrivHead">&#128302; Favourite cyphers</div>'
		o += '<div class="profileNote">Up to four, shown in their own colours. Picked from the cyphers you have switched on.</div>'
		o += '<div class="frFavRow">' + frFavPickerHtml(s.fav_ciphers || []) + '</div>'

		frBody(o, tok)
	}).catch(function (err) { frBody(profileErr(err), tok) })
}

function frToggleRole(key) {
	friendsPrivacyGet().then(function (s) {
		var mine = (s.roles || []).slice()
		var at = mine.indexOf(key)
		if (at > -1) mine.splice(at, 1)
		else {
			if (mine.length >= 5) { displayCalcNotification("Five at most — take one off first", 2400); return null }
			mine.push(key)
		}
		return friendsPrivacySet({ roles: mine })
	}).then(function (done) {
		if (done === null) return
		renderProfileProfileTab()
	}).catch(function (err) { displayCalcNotification(err.message || "Could not save", 2600) })
}

// Offered from the cyphers that are switched on, because those are the ones
// whose colours the profile can actually draw.
function frFavPickerHtml(current) {
	var o = ''
	for (var i = 0; i < current.length; i++) {
		var col = (typeof profileCipherColor === "function") ? profileCipherColor(current[i]) : null
		o += '<span class="frFav"' + (col ? ' style="color:' + col + ';border-color:' + col + '"' : '') + '>'
		o += authEsc(current[i])
		o += '<span class="frFavX" title="Remove" onclick="frRemoveFav(&quot;' + authEscJs(current[i]) + '&quot;)">&#215;</span>'
		o += '</span>'
	}
	if (current.length < 4) {
		o += '<select class="frSelect frFavAdd" onchange="frAddFav(this.value); this.selectedIndex = 0;">'
		o += '<option value="">+ Add a cypher…</option>'
		if (typeof cipherList !== "undefined") {
			for (var c = 0; c < cipherList.length; c++) {
				if (!cipherList[c].enabled) continue
				if (current.indexOf(cipherList[c].cipherName) > -1) continue
				o += '<option value="' + authEsc(cipherList[c].cipherName) + '">' + authEsc(cipherList[c].cipherName) + '</option>'
			}
		}
		o += '</select>'
	} else {
		o += '<span class="profileWhen">Four is the limit</span>'
	}
	return o
}

function frAddFav(name) {
	if (!name) return
	friendsPrivacyGet().then(function (s) {
		var mine = (s.fav_ciphers || []).slice()
		if (mine.indexOf(name) > -1 || mine.length >= 4) return null
		mine.push(name)
		return friendsPrivacySet({ fav_ciphers: mine })
	}).then(function (done) {
		if (done === null) return
		renderProfileProfileTab()
	}).catch(function (err) { displayCalcNotification(err.message || "Could not save", 2600) })
}

function frRemoveFav(name) {
	friendsPrivacyGet().then(function (s) {
		var mine = (s.fav_ciphers || []).filter(function (n) { return n !== name })
		return friendsPrivacySet({ fav_ciphers: mine })
	}).then(function () {
		renderProfileProfileTab()
	}).catch(function (err) { displayCalcNotification(err.message || "Could not save", 2600) })
}

// ---- account ----------------------------------------------------------

function renderProfileAccount() {
	var av = authAvatarUrl()
	var o = ''
	// The picture is a button. Clicking it opens the choices; the file input
	// itself is never on show, because "Choose file / no file chosen" is the
	// browser's widget, not ours, and it says nothing useful sitting there.
	o += '<div class="profileAccountHead">'
	o += '<button type="button" class="profileAvatarPick" onclick="profileAvatarMenu(true)" title="Change your picture">'
	o += av ? '<img class="profileBigAvatar" src="'+authEsc(av)+'" alt="">'
	        : '<div class="profileBigAvatar profileLbFallback">'+authEsc(authDisplayName().charAt(0).toUpperCase())+'</div>'
	o += '<span class="profileAvatarOverlay">Change</span>'
	o += '</button>'
	o += '<div><div class="profileAccountName">'+authEsc(authDisplayName())+'</div>'
	o += '<div class="profileAccountSub">'+authEsc(authUser.email || "Discord account")+'</div></div>'
	o += '</div>'

	// hidden until the picture is clicked
	o += '<div id="profileAvatarOpts" class="profileAvatarOpts hideValue">'
	o += '<div class="profileNote">PNG, JPEG, WebP or GIF. Large photos are resized for you.</div>'
	o += '<div class="profileAvatarRow">'
	o += '<button class="profileMiniBtn" id="profileAvatarBtn" onclick="profileAvatarBrowse()">Upload a picture</button>'
	if (authProfile && authProfile.avatar_url) {
		o += '<button class="profileMiniBtn profileMiniDanger" onclick="profileAvatarRemove()">Remove current</button>'
	}
	o += '<button class="profileMiniBtn" onclick="profileAvatarMenu(false)">Cancel</button>'
	o += '</div></div>'
	o += '<input type="file" id="profileAvatarFile" accept="image/png,image/jpeg,image/webp,image/gif" class="hideValue" onchange="profileAvatarPickAndUpload()">'
	o += '<div id="profileAvatarMsg" class="profileNote hideValue"></div>'

	// display name lives here now that the panel is the whole profile, rather
	// than sending people off to a separate page for one field
	o += '<div class="profileNameRow">'
	o += '<label class="contactLabel" for="profileDisplayName">Username</label>'
	o += '<div class="profileSearchRow">'
	o += '<input type="text" id="profileDisplayName" class="profileSearchInput" maxlength="32" placeholder="Shown on the leaderboard" value="'+authEsc((authProfile && authProfile.username) ? authProfile.username : "")+'">'
	o += '<button class="profileMiniBtn" onclick="profileSaveName()">Save</button>'
	o += '</div>'
	o += '<div id="profileNameMsg" class="profileNote hideValue"></div>'
	o += '</div>'

	// Privacy - moved up from the old Friends ▸ Privacy tab, right after the
	// name it belongs beside: who can find and see you is part of the account,
	// not something bolted onto Friends. Loads on its own (async), so the rest
	// of the tab does not wait on it.
	o += '<div id="profileAccountPrivacy"><div class="profileLoading">Loading…</div></div>'

	// Closing the account. Deliberately last, visually separated, and asks for
	// the word to be typed rather than relying on a single click - this cannot
	// be undone and there is no backup to restore from.
	o += '<div class="profileDanger">'
	o += '<div class="profileDangerTitle">Close your account</div>'
	o += '<div class="profileNote">This permanently deletes your account and everything attached to it: your email and login, saved history, workspace, presets, published phrases and profile picture. It cannot be undone.</div>'
	o += '<div class="profileDangerRow">'
	o += '<input type="text" id="profileDeleteConfirm" class="profileSearchInput" placeholder="Type DELETE to confirm" autocomplete="off" spellcheck="false" oninput="profileDeleteGate()">'
	o += '<button class="profileMiniBtn profileMiniDanger" id="profileDeleteBtn" onclick="profileDeleteAccount()" disabled>Delete my account</button>'
	o += '</div>'
	o += '<div id="profileDeleteMsg" class="profileNote hideValue"></div>'
	o += '</div>'

	var tok = profileRenderSeq
	profileBody(o)
	renderAccountPrivacy(tok)
}

// Who can send you a friend request, and what others can see - moved here
// from the old Friends ▸ Privacy tab. Renders into its own #profileAccountPrivacy
// container (rather than the whole Account body) so toggling a switch or the
// master "what others can see" control doesn't have to redraw the avatar,
// display name or delete-account section around it.
function renderAccountPrivacy(tok) {
	var host = document.getElementById("profileAccountPrivacy")
	if (host === null) return
	Promise.all([
		friendsPrivacyGet(), friendsRoleOptions(),
		(typeof forumNotifSettingGet === "function") ? forumNotifSettingGet() : Promise.resolve(true)
	]).then(function (both) {
		if (tok !== undefined && tok !== profileRenderSeq) return
		host = document.getElementById("profileAccountPrivacy")
		if (host === null) return
		var s = both[0]
		var forumNotifOn = both[2]
		var o = ''

		// One question, three answers, laid out as cards you press rather than
		// boxes you tick. The old row of chips read as a filter - something you
		// were narrowing - when it is a single choice about who may contact you.
		o += '<div class="frPrivHead">&#128274; Who can send you a friend request?</div>'
		o += '<div class="frChoice">'
		o += frChoiceCard(s.friend_policy, "everyone", "&#127758;", "Everyone",
			"Any signed-in member can ask.")
		o += frChoiceCard(s.friend_policy, "friends_of_friends", "&#128101;", "Friends of friends",
			"Only people who already share a friend with you.")
		o += frChoiceCard(s.friend_policy, "nobody", "&#128275;", "Nobody",
			"Nobody can ask. You can still send requests yourself.")
		o += '</div>'

		// A single switch for the whole group, next to the heading it governs -
		// five individual taps to go fully private (or fully visible again) was
		// one tap too many for a setting people reach for in a hurry.
		var allOn = !!(s.public_profile && s.show_online && s.show_last_active && s.show_mutuals && s.show_friend_count)
		o += '<div class="frPrivHead frPrivHeadRow"><span>&#128065; What others can see</span>'
		o += '<button class="profileMiniBtn" onclick="frToggleAllVisibility(' + (allOn ? 'false' : 'true') + ')">'
		o += (allOn ? 'Turn all off' : 'Turn all on') + '</button></div>'
		// Two per row - five switches down a single column ran the whole section
		// long for how little each one says. My profile pairs with Online since
		// they are read together (the first is pointless without the second).
		o += '<div class="frSwitchGrid">'
		o += frSwitch("public_profile", s.public_profile, "&#127760;", "My profile",
			"Off hides you from search and discovery completely.")
		o += frSwitch("show_online", s.show_online, "&#128994;", "When I am online", "")
		o += frSwitch("show_last_active", s.show_last_active, "&#128338;", "When I was last active", "")
		o += frSwitch("show_mutuals", s.show_mutuals, "&#129309;", "Mutual friends", "")
		o += frSwitch("show_friend_count", s.show_friend_count, "&#128101;", "How many friends I have", "")
		o += '</div>'

		o += '<div class="frPrivHead">&#128276; Notifications</div>'
		o += '<div class="frSwitchGrid">'
		o += frSwitch("forum_notifications", forumNotifOn, "&#127760;", "Global Forum Notifications",
			"Receive a notification whenever somebody creates a new Forum topic.")
		o += '</div>'
		o += '<div class="frPrivFoot">Direct replies, @here mentions and topics you have opened notify you either way - this only covers brand new topics.</div>'

		o += '<div class="frPrivFoot">&#128274; Your email address is never shown to anyone, whatever these are set to.</div>'
		host.innerHTML = o
	}).catch(function (err) { host.innerHTML = profileErr(err) })
}

// Flips every "what others can see" switch to the same state in one go.
// public_profile is included deliberately: "off" here should genuinely make
// you invisible, not leave the one switch that matters still on.
function frToggleAllVisibility(on) {
	var patch = { public_profile: on, show_online: on, show_last_active: on, show_mutuals: on, show_friend_count: on }
	friendsPrivacySet(patch).then(function () {
		renderAccountPrivacy(profileRenderSeq)
	}).catch(function (err) { displayCalcNotification(err.message || "Could not save", 2600) })
}

// The button only wakes up once the word is typed exactly.
function profileDeleteGate() {
	var box = document.getElementById("profileDeleteConfirm")
	var btn = document.getElementById("profileDeleteBtn")
	if (box === null || btn === null) return
	btn.disabled = (box.value.trim().toUpperCase() !== "DELETE")
}

function profileDeleteAccount() {
	var box = document.getElementById("profileDeleteConfirm")
	if (box === null || box.value.trim().toUpperCase() !== "DELETE") return
	// no window.confirm here: suppressed in ordinary use, it returns false and
	// would block the deletion outright. Typing the word is the gate.

	var btn = document.getElementById("profileDeleteBtn")
	var msg = document.getElementById("profileDeleteMsg")
	if (btn !== null) btn.disabled = true
	if (msg !== null) {
		msg.className = "profileNote"
		msg.textContent = "Deleting…"
		msg.classList.remove("hideValue")
	}

	accountDelete().then(function () {
		window.location.href = "index.html"
	}).catch(function (err) {
		if (msg !== null) {
			msg.className = "profileNote profileWarn"
			msg.textContent = (err && err.message) ? err.message : "Could not delete the account"
		}
		if (btn !== null) btn.disabled = false
	})
}

// Shows or hides the picture options. They start hidden so the account tab is
// just the picture and the name until you ask to change it.
function profileAvatarMenu(show) {
	var el = document.getElementById("profileAvatarOpts")
	if (el !== null) el.classList.toggle("hideValue", !show)
}

function profileAvatarBrowse() {
	document.getElementById("profileAvatarFile").click()
}

// Picking a file uploads it. Choosing a picture and then having to press a
// second button is a step with no decision in it.
function profileAvatarPickAndUpload() {
	var f = document.getElementById("profileAvatarFile").files[0]
	if (!f) return
	profileAvatarUpload()
}

// Saves the name shown on the leaderboard and beside the avatar.
function profileSaveName() {
	var box = document.getElementById("profileDisplayName")
	var msg = document.getElementById("profileNameMsg")
	if (box === null) return
	var show = function (t, warn) {
		msg.className = "profileNote" + (warn ? " profileWarn" : " profileOk")
		msg.textContent = t
		msg.classList.remove("hideValue")
	}
	// The shared rules (auth.js), the same ones the database enforces. This
	// used to check the length only, so it would send a name the other two
	// forms refused - and it would clear the name if the box was emptied. A
	// username is required now; it can be changed, not removed.
	var name = authUsernameNormalize(box.value)
	var problem = authUsernameProblem(name)
	if (problem) { show(problem, true); return }
	updateProfile({ username: name }).then(function () {
		show("Saved.", false)
		renderAuthNav()
	}).catch(function (err) {
		show(authUsernameError(err) || ((err && err.message) ? err.message : "Could not save"), true)
	})
}

function profileAvatarUpload() {
	var f = document.getElementById("profileAvatarFile").files[0]
	var msg = document.getElementById("profileAvatarMsg")
	var show = function (t, warn) {
		msg.className = "profileNote" + (warn ? " profileWarn" : " profileOk")
		msg.textContent = t
		msg.classList.remove("hideValue")
	}
	var problem = avatarValidate(f)
	if (problem) { show(problem, true); return }

	document.getElementById("profileAvatarBtn").disabled = true
	show("Uploading…", false)
	avatarUpload(f).then(function () {
		document.getElementById("profileAvatarBtn").disabled = false
		renderAuthNav()
		renderProfileAccount()
		displayCalcNotification("Profile picture updated", 1800)
	}).catch(function (err) {
		document.getElementById("profileAvatarBtn").disabled = false
		show(err.message || "Upload failed", true)
	})
}

function profileAvatarRemove() {
	avatarRemove().then(function () {
		renderAuthNav()
		renderProfileAccount()
	}).catch(function (err) {
		var msg = document.getElementById("profileAvatarMsg")
		msg.className = "profileNote profileWarn"
		msg.textContent = err.message || "Could not remove"
		msg.classList.remove("hideValue")
	})
}

// ---- saved CSVs -------------------------------------------------------
//
// The History Table kept as the app's own CSV, so a saved copy loads back
// through the ordinary import path rather than a second reader.

function renderProfileCsv() {
	var tok = profileRenderSeq
	csvList().then(function (rows) {
		var count = (typeof sHistory !== "undefined") ? sHistory.length : 0
		var o = ''
		o += '<div class="profileNote">Save the History Table as a CSV against your account, and load it back whenever you want. Load adds the saved phrases to the table you have open; Replace clears it first.</div>'

		o += '<div class="profileSearchRow">'
		o += '<input type="text" id="csvName" class="profileSearchInput" maxlength="60" placeholder="Name this CSV&hellip;" onkeydown="profileCsvNameKey(event)">'
		o += '<button class="profileMiniBtn" onclick="profileCsvSave()"' + (count === 0 ? ' disabled title="The History Table is empty"' : '') + '>Save ' + count + ' row' + (count === 1 ? '' : 's') + '</button>'
		o += '</div>'

		if (rows.length === 0) {
			o += '<div class="profileNote">Nothing saved yet.</div>'
			profileBody(o, tok); return
		}

		o += '<div class="profileList">'
		rows.forEach(function (r) {
			var nm = authEsc(r.name).replace(/"/g, '&quot;')
			o += '<div class="profileRow">'
			o += '<span class="profileRowPhrase" onclick="profileCsvLoad(&quot;' + r.id + '&quot;,false)" title="Load into the History Table">' + authEsc(r.name) + '</span>'
			o += '<span class="profileRowActions">'
			o += '<span class="profileWhen">' + r.rows + ' rows</span>'
			o += '<button class="profileMiniBtn" onclick="profileCsvLoad(&quot;' + r.id + '&quot;,false)">Load</button>'
			o += '<button class="profileMiniBtn" onclick="profileCsvLoad(&quot;' + r.id + '&quot;,true)" title="Clear the table first, then load">Replace</button>'
			o += '<button class="profileMiniBtn" onclick="profileCsvDownload(&quot;' + r.id + '&quot;)" title="Download as a file">&#8595;</button>'
			o += '<button class="profileMiniBtn profileMiniDanger" onclick="profileCsvDelete(this,&quot;' + r.id + '&quot;)">&#215;</button>'
			o += '</span></div>'
		})
		o += '</div>'
		profileBody(o, tok)
	}).catch(function (err) { profileBody(profileErr(err), tok) })
}

function profileCsvNameKey(e) {
	if (e.key === "Enter") { e.preventDefault(); profileCsvSave() }
}

function profileCsvSave() {
	var box = document.getElementById("csvName")
	var name = (box === null) ? "" : box.value.trim()
	if (name === "") { displayCalcNotification("Give the CSV a name", 1800); return }
	if (typeof sHistory === "undefined" || sHistory.length === 0) {
		displayCalcNotification("The History Table is empty", 1800); return
	}
	var text = buildHistoryCSV(sHistory)
	csvSave(name, text, sHistory.length).then(function (what) {
		displayCalcNotification(what === "updated" ? "CSV updated" : "CSV saved", 1800)
		renderProfileCsv()
	}).catch(function (err) {
		displayCalcNotification(err.message || "Could not save", 2400)
	})
}

function profileCsvLoad(id, clearFirst) {
	csvLoad(id).then(function (row) {
		if (clearFirst) {
			sHistory = []
			if (typeof histDisplayOrder !== "undefined") histDisplayOrder = null
		}
		importFileAction(row.csv, true) // the app's own CSV reader, given the text directly
		closeAllOpenedMenus()
		displayCalcNotification("Loaded " + row.name, 2000)
	}).catch(function (err) {
		displayCalcNotification(err.message || "Could not load", 2400)
	})
}

function profileCsvDownload(id) {
	csvLoad(id).then(function (row) {
		download(row.name.replace(/[^\w.-]+/g, "_") + ".txt",
			'data:text/plain;charset=utf-8,' + encodeURIComponent(row.csv))
	}).catch(function (err) {
		displayCalcNotification(err.message || "Could not download", 2400)
	})
}

function profileCsvDelete(btn, id) {
	if (!profileConfirmClick(btn)) return
	csvDelete(id).then(renderProfileCsv)
		.catch(function (err) { profileBody(profileErr(err)) })
}

// Birth charts live in profile-chart.js: the tab grew its own inputs, two
// zodiacs and a transit list, which is more than belongs in here.

