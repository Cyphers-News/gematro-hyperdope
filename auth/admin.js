// ======================= Admin client =======================
//
// Every call here is an RPC whose first act, in the database, is
// admin_require(). Nothing in this file is a permission check - hiding the
// panel and greying out a button is presentation, and a member who opens the
// console gets the same refusal a member who does not would have got.
//
// So: if you are reading this looking for where admin access is decided, it is
// not here. It is admin_require() in 20260806030000_admin.sql.

function adminClient() {
	var c = (typeof getAuthClient === "function") ? getAuthClient() : null
	if (c === null || typeof authUser === "undefined" || authUser === null) return null
	return c
}

function adminErr(err) {
	var msg = (err && err.message) ? String(err.message) : "Something went wrong"
	if (/does not exist|schema cache|PGRST202/i.test(msg)) {
		return new Error("The admin migration has not been run on this database yet.")
	}
	return new Error(msg.replace(/^.*?:\s*/, "").trim() || "Something went wrong")
}

function adminRpc(name, args) {
	var c = adminClient()
	if (c === null) return Promise.reject(new Error("Not signed in"))
	return c.rpc(name, args || {}).then(function (res) {
		if (res.error) {
			var refused = adminErr(res.error)
			refused.adminTransactionRefused = true
			throw refused
		}
		return res.data
	}, function (err) {
		var uncertain = adminErr(err)
		uncertain.adminOutcomeUncertain = true
		throw uncertain
	})
}

// ---- am I one? --------------------------------------------------------
//
// Cached for the session. The answer only changes when another admin changes
// it, and if that happens mid-session the next privileged call fails properly
// rather than this being wrong in a way that matters.

var adminIsAdmin = null

function adminCheckSelf() {
	if (adminIsAdmin !== null) return Promise.resolve(adminIsAdmin)
	return adminRpc("is_admin", {}).then(function (v) {
		adminIsAdmin = !!v
		return adminIsAdmin
	}).catch(function () { adminIsAdmin = false; return false })
}

// ---- the badge --------------------------------------------------------
//
// One fetch of the admin ids, then any name anywhere can be decorated without
// changing the shape of the query that produced it. Adding is_admin to every
// list function would have meant altering half a dozen return types.

var adminIdSet = null
var adminIdsAt = 0
var ADMIN_IDS_TTL = 300000 // five minutes; staff lists do not churn

function adminIds() {
	var now = Date.now()
	if (adminIdSet !== null && (now - adminIdsAt) < ADMIN_IDS_TTL) return Promise.resolve(adminIdSet)
	return adminRpc("admin_list", {}).then(function (rows) {
		var set = {}
		;(rows || []).forEach(function (r) { set[r.id] = true })
		adminIdSet = set
		adminIdsAt = Date.now()
		return set
	}).catch(function () { return adminIdSet || {} })
}

function adminIsKnownAdmin(id) { return !!(adminIdSet && adminIdSet[id]) }

// The badge itself. Returned as markup so it can be dropped straight into the
// lists that already build their own HTML.
function adminBadgeHtml(id) {
	return adminIsKnownAdmin(id) ? '<span class="adminBadge" title="Administrator">&#128737; Admin</span>' : ''
}

// ---- reads ------------------------------------------------------------

function adminStats() {
	return adminRpc("admin_stats", {}).then(function (r) { return (r && r.length) ? r[0] : null })
}
function adminUsers(q, sort, status, limit, offset) {
	return adminRpc("admin_users", {
		q: q || null, sort: sort || "recent", status_filter: status || null,
		lim: limit || 50, off: offset || 0
	}).then(rowsOr)
}
function adminOnline(mins)         { return adminRpc("admin_online", { window_minutes: mins || 5 }).then(rowsOr) }
function adminReports(status, sort){ return adminRpc("admin_reports", { status_filter: status || null, sort: sort || "newest" }).then(rowsOr) }
function adminReportContext(id)    { return adminRpc("admin_report_context", { report: id }).then(rowsOr) }
function adminAudit(limit)         { return adminRpc("admin_audit_list", { lim: limit || 100 }).then(rowsOr) }
function adminPhraseQueue(status, sort, limit) {
	return adminRpc("admin_phrase_queue", {
		status_filter: status || "pending",
		sort: sort || "recent",
		lim: limit || 300
	}).then(rowsOr)
}

function rowsOr(r) { return r || [] }

// ---- writes -----------------------------------------------------------

function adminSetStatus(id, status, reason, until) {
	return adminRpc("admin_set_status", { target: id, new_status: status, reason: reason || null, until: until || null })
}
function adminSetAdmin(id, on)     { return adminRpc("admin_set_admin", { target: id, make_admin: !!on }) }
function adminDeleteUser(id)       { return adminRpc("admin_delete_user", { target: id }) }
function adminReportStatus(id, s, note) {
	return adminRpc("admin_report_status", { report: id, new_status: s, note: note || null })
}
function adminPhraseDecide(id, decision, text) {
	return adminRpc("admin_phrase_decide", { target: id, decision: decision, edited_text: text || null })
}
function adminPhraseDecideBatch(items) {
	return adminRpc("admin_phrase_decide_batch", { items: items }).then(rowsOr)
}

// Password resets, without the panel ever holding the address.
//
// The user list no longer returns emails, so this asks the database for one
// at the moment of sending. admin_user_email() checks admin rights, writes an
// audit line - reading an address is the one thing this design otherwise
// prevents, so the exception leaves a trace - and hands it back for the single
// call that needs it. It is not stored, not rendered, and not logged here.
function adminSendReset(id) {
	var c = adminClient()
	if (c === null) return Promise.reject(new Error("Not signed in"))
	return adminRpc("admin_user_email", { target: id }).then(function (addr) {
		// the reset endpoint is behind the same bot check as the public forms,
		// so the panel carries a Turnstile token too (auth/captcha.js)
		return authWithCaptcha(function (captchaToken) {
			return c.auth.resetPasswordForEmail(addr, {
				redirectTo: window.location.origin + "/reset-password.html",
				captchaToken: captchaToken
			})
		}).then(function () {
			return true
		}, function (err) {
			throw adminErr(err)
		})
	})
}

// ---- db.txt size --------------------------------------------------------
//
// Not a database row - db.txt is a static file the site ships, loaded into
// every visitor's browser on every page load, so its size is asked of the
// file itself rather than tracked anywhere. A HEAD request reads the size
// from Content-Length without downloading the whole ~2MB file; falls back to
// a real fetch only if a host doesn't send that header on HEAD.

var ADMIN_DB_SIZE_CAP = 4 * 1024 * 1024      // stop suggesting growth past this
var ADMIN_DB_SIZE_WARN = 3.2 * 1024 * 1024   // 80% of the cap - a heads-up, not yet urgent

function adminDbFileSize() {
	return fetch("db.txt", { method: "HEAD", cache: "no-store" }).then(function (res) {
		var len = res.headers.get("content-length")
		if (len !== null) return parseInt(len, 10)
		return fetch("db.txt", { cache: "no-store" })
			.then(function (r) { return r.blob() })
			.then(function (b) { return b.size })
	})
}

// ---- presence ---------------------------------------------------------

function adminOnlineNow(lastActiveAt) {
	if (!lastActiveAt) return false
	var t = Date.parse(lastActiveAt)
	return isFinite(t) && (Date.now() - t) < 5 * 60 * 1000
}

// ---- wiring -----------------------------------------------------------
//
// Loaded on the calculator as well as the panel, so the badge can be drawn and
// the nav can offer the shortcut. Both are cosmetic; the panel and every
// function behind it check for themselves.

$(document).ready(function () {
	if (typeof onAuthReady !== "function") return
	onAuthReady(function (user) {
		if (user === null) return
		adminIds()
		adminCheckSelf().then(function (yes) {
			if (yes && typeof renderAuthNav === "function") renderAuthNav()
		})
	})
})
