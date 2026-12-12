// ===================== Bot check (Cloudflare Turnstile) =====================
//
// Once "Enable Captcha protection" is switched on in Supabase (Authentication
// -> Attack Protection, provider Turnstile), the server refuses sign-up,
// sign-in, password-reset and resend requests that do not carry a Turnstile
// token. This file renders the widget and hands the token to auth.js, which
// attaches it to those four calls. Discord sign-in is OAuth and needs none.
//
// Pages that include this file: login, register, forgot-password, admin.
// Every other page (index, profile, reset-password) never sends a protected
// request, so auth.js simply sends no token there.
//
// The site key below is public by design, like the Supabase anon key: it only
// says which widget to draw. The matching secret lives in Supabase and nowhere
// in this repository.
//
// Managed mode with appearance "interaction-only" means nothing is drawn
// unless Cloudflare decides a visitor needs a challenge; most people never see
// it. A token is single-use and expires after five minutes, so the widget is
// reset after every protected request to fetch a fresh one.
//
// Failure is soft on purpose: if the widget cannot load (ad blocker, offline
// script) the request still goes out without a token. Supabase then either
// accepts it (captcha switch still off) or refuses it with a message that
// authFriendlyError turns into a plain instruction to the visitor. Nothing
// here can lock people out on its own.

var CAPTCHA_SITE_KEY = "0x4AAAAAAGsjki1-2-zq_3eo"
var CAPTCHA_WAIT_MS = 10000

var captchaWidgetId = null
var captchaToken = ""
var captchaWaiters = []
var captchaUnavailable = false

// Named in the ?onload= parameter of the Turnstile script tag, so it runs as
// soon as api.js has loaded, however late that is relative to this file.
function captchaInit() {
	var host = document.getElementById("captcha")
	if (!host || typeof turnstile === "undefined") return
	captchaWidgetId = turnstile.render(host, {
		sitekey: CAPTCHA_SITE_KEY,
		theme: "dark",
		appearance: "interaction-only",
		"response-field": false,
		callback: function (token) {
			captchaToken = token
			captchaUnavailable = false
			captchaFlush()
		},
		"expired-callback": function () {
			captchaToken = ""
			if (captchaWidgetId !== null) turnstile.reset(captchaWidgetId)
		},
		"error-callback": function () {
			captchaToken = ""
			captchaUnavailable = true
			captchaFlush()
			return true  // handled here; keep Turnstile from logging it as unhandled
		},
		"timeout-callback": function () {
			captchaToken = ""
			if (captchaWidgetId !== null) turnstile.reset(captchaWidgetId)
		}
	})
}

// Hands every pending caller whatever is available right now: a token, or
// nothing when the widget has given up. Callers never wait past this point.
function captchaFlush() {
	var waiters = captchaWaiters
	captchaWaiters = []
	for (var i = 0; i < waiters.length; i++) {
		clearTimeout(waiters[i].timer)
		waiters[i].resolve(captchaToken || undefined)
	}
}

// Resolves with the current token, waiting a little for the widget when the
// visitor submits before Cloudflare has answered. Never rejects: on a widget
// that failed or a wait that ran out it resolves with undefined and lets the
// server decide (see the note at the top).
function captchaGetToken() {
	return new Promise(function (resolve) {
		if (captchaToken) return resolve(captchaToken)
		if (captchaUnavailable || typeof turnstile === "undefined" && !document.getElementById("captcha")) return resolve(undefined)
		var entry = { resolve: resolve, timer: null }
		entry.timer = setTimeout(function () {
			captchaWaiters = captchaWaiters.filter(function (w) { return w !== entry })
			resolve(undefined)
		}, CAPTCHA_WAIT_MS)
		captchaWaiters.push(entry)
	})
}

// Called after a protected request has been sent, whatever its outcome: the
// token it carried is spent, so the widget fetches a new one.
function captchaConsume() {
	captchaToken = ""
	if (captchaWidgetId !== null && typeof turnstile !== "undefined") turnstile.reset(captchaWidgetId)
}
