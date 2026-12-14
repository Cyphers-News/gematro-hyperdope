// ========================= Authentication =========================
//
// Supabase Auth wrapper for the calculator. Supabase owns everything sensitive:
// it hashes passwords (bcrypt), issues and refreshes the session JWT, holds the
// Discord client secret, sends verification and reset emails, and rate limits
// auth endpoints. Nothing here ever sees or stores a password.
//
// Session storage: supabase-js keeps the JWT in localStorage and refreshes it
// automatically. HttpOnly cookies are not available to a static site, since
// only a server can set them; the protection that actually matters for the data
// is Row Level Security, which is enforced by Postgres regardless of where the
// token is kept. See supabase/migrations/ for those policies.

var authClient = null
var authUser = null       // current auth user, null when signed out
var authProfile = null    // matching row from public.profiles
var authReadyCallbacks = []
var authReady = false

// All session changes pass through one actor boundary. Account-owned views can
// discard transient rows here instead of trying to infer identity changes from
// individual sign-in, sign-out, refresh, or cross-tab events downstream.
function authApplyUser(nextUser) {
	var previousId = authUser && authUser.id ? String(authUser.id) : ""
	var nextId = nextUser && nextUser.id ? String(nextUser.id) : ""
	authUser = nextUser || null
	if (previousId === nextId) return false
	authProfile = null
	if (typeof profileAuthActorChanged === "function") profileAuthActorChanged(previousId, nextId)
	return true
}

// ---- client -----------------------------------------------------------

// PostgREST checks the bearer against server time. A laptop clock that falls
// behind can leave the SDK convinced that a rejected token is still current.
function authExpiredJwtError(err) {
	return !!err && /^jwt expired(?:$|\s|:)/i.test(err.message || "")
}

// The session id only binds a retry to its original sign-in. Supabase still
// authenticates every request. Never substitute another account's new token.
function authReadSessionId(token) {
	try {
		var payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
		var id = JSON.parse(atob(payload)).session_id
		return typeof id === "string" ? id : ""
	} catch (e) { return "" }
}

var authReadRefreshes = new Map()
async function authRecoverReadToken(rejected) {
	var sessionId = authReadSessionId(rejected)
	if (!sessionId) return null
	var auth = authClient.auth
	var result = await auth.getSession()
	var session = result.data.session
	if (result.error || !session || authReadSessionId(session.access_token) !== sessionId) return null
	if (session.access_token === rejected) {
		result = await auth.refreshSession()
		session = result.data.session
	}
	if (result.error || !session || session.access_token === rejected ||
		authReadSessionId(session.access_token) !== sessionId) return null
	return session.access_token
}

// The SDK supplies a URL and fetch options. Replay only an explicitly expired
// database GET, once. Writes, auth endpoints and ordinary failures pass through.
async function authFetch(url, options) {
	var response = await fetch(url, options)
	if (response.status !== 401 || !options || options.method !== "GET" ||
		!String(url).startsWith(SUPABASE_URL + "/rest/v1/")) return response
	var headers = new Headers(options.headers)
	var bearer = headers.get("Authorization") || ""
	if (!bearer.startsWith("Bearer ") || bearer === "Bearer " + SUPABASE_ANON_KEY) return response
	try {
		if (!authExpiredJwtError(await response.clone().json())) return response
		var rejected = bearer.slice(7)
		var refresh = authReadRefreshes.get(rejected)
		if (!refresh) {
			refresh = authRecoverReadToken(rejected).finally(function () { authReadRefreshes.delete(rejected) })
			authReadRefreshes.set(rejected, refresh)
		}
		var token = await refresh
		if (!token || (options.signal && options.signal.aborted)) return response
		headers.set("Authorization", "Bearer " + token)
	} catch (e) { return response }
	var retry = await fetch(url, Object.assign({}, options, { headers: headers }))
	if (!retry.ok) return retry
	// A sign-out or account switch can also land while the replay is on the
	// wire. History restoration must never merge those late rows locally.
	var active = await authClient.auth.getSession()
	var session = active.data.session
	return !active.error && session && authReadSessionId(session.access_token) === authReadSessionId(token)
		? retry : response
}

function getAuthClient() {
	if (authClient !== null) return authClient
	if (typeof supabase === "undefined" || !authIsConfigured()) return null
	authClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
		global: { fetch: authFetch },
		auth: {
			persistSession: true,      // stay signed in across reloads
			autoRefreshToken: true,    // renew before the JWT expires
			detectSessionInUrl: true   // consume the token in the OAuth/reset redirect
		}
	})
	return authClient
}

// Run fn once the initial session lookup has finished, so pages never flash the
// signed-out state before the stored session is restored.
function onAuthReady(fn) {
	if (authReady) { fn(authUser); return }
	authReadyCallbacks.push(fn)
}

function fireAuthReady() {
	authReady = true
	while (authReadyCallbacks.length) authReadyCallbacks.shift()(authUser)
}

function initAuth() {
	var client = getAuthClient()
	if (client === null) { fireAuthReady(); return }

	client.auth.getSession().then(function (res) {
		var session = res.data ? res.data.session : null
		authApplyUser(session ? session.user : null)
		if (authUser) {
			syncProfile().then(fireAuthReady).catch(fireAuthReady)
		} else {
			fireAuthReady()
		}
	}).catch(fireAuthReady)

	// keeps every open tab in step: signing out in one signs out the others
	client.auth.onAuthStateChange(function (event, session) {
		authApplyUser(session ? session.user : null)
		if (typeof renderAuthNav === "function") renderAuthNav()
		if (authUser && (event === "SIGNED_IN" || event === "USER_UPDATED")) {
			// a signed-in account without a username is asked for one
			// (auth/username-gate.js) once its profile is here
			syncProfile().then(function () {
				if (typeof usernameGateRefresh === "function") usernameGateRefresh()
			}).catch(function () {})
		}
	})
}

// ---- validation -------------------------------------------------------
//
// Mirrored server-side by Supabase (email format, password length, duplicate
// accounts). Checking here as well just gives faster, friendlier feedback.

function authValidEmail(email) {
	return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim())
}

// Returns an array of unmet requirements, empty when the password is strong.
function authPasswordProblems(pw) {
	var out = []
	if (pw.length < 10) out.push("at least 10 characters")
	if (!/[a-z]/.test(pw)) out.push("a lowercase letter")
	if (!/[A-Z]/.test(pw)) out.push("an uppercase letter")
	if (!/[0-9]/.test(pw)) out.push("a number")
	return out
}

function authPasswordStrength(pw) {
	var score = 0
	if (pw.length >= 10) score++
	if (pw.length >= 14) score++
	if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++
	if (/[0-9]/.test(pw)) score++
	if (/[^A-Za-z0-9]/.test(pw)) score++
	return Math.min(score, 5)
}

// ---- usernames --------------------------------------------------------
//
// A username is required: it is how a member is shown everywhere - the
// leaderboards, the forum, chat, reports. These are the same rules the
// database enforces (username_problem() in
// supabase/migrations/20260919000000_required_usernames.sql); checking here
// as well just answers instantly. The database is the one that decides.

var AUTH_USERNAME_RESERVED = ["admin", "administrator", "admins", "mod", "mods", "moderator", "moderators",
	"support", "system", "staff", "root", "owner", "superuser", "sysadmin", "security", "help", "helpdesk",
	"official", "cyphers", "cyphersnews", "cyphersofficial", "cyphersteam", "anonymous", "anon", "unknown",
	"guest", "user", "member", "nobody", "null", "undefined", "deleted", "deleteduser"]

// Tidied the way the database stores it: outer spaces off, inner runs to one.
function authUsernameNormalize(name) {
	var s = String(name === null || name === undefined ? "" : name)
	if (s.normalize) s = s.normalize("NFKC")
	return s.replace(/^\s+|\s+$/g, "").replace(/\s+/g, " ")
}

// null when acceptable, otherwise the reason, worded for the member
function authUsernameProblem(name) {
	var n = authUsernameNormalize(name)
	if (n === "") return "Choose a username."
	if (n.length < 2 || n.length > 32) return "Use between 2 and 32 characters."
	if (!/^[A-Za-z0-9 ._\-]+$/.test(n)) return "Use letters, numbers, spaces, dots, dashes and underscores only."
	if (!/^[A-Za-z0-9]/.test(n) || !/[A-Za-z0-9]$/.test(n)) return "Start and end with a letter or a number."
	if (/[ ._\-]{2}/.test(n)) return "Do not put two spaces, dots, dashes or underscores together."
	var key = n.toLowerCase().replace(/[\s._\-]/g, "")
	if (AUTH_USERNAME_RESERVED.indexOf(key) > -1 || key.indexOf("admin") > -1 || key.indexOf("moderator") > -1) {
		return "That name is reserved. Please choose another."
	}
	return null
}

// Asks the database whether a name is acceptable and free. Resolves to null
// (fine) or a reason. If the check itself is unavailable - offline, or the
// database has not had the migration yet - it resolves to null and lets the
// save or sign-up be the judge, rather than blocking on a check that cannot run.
function authUsernameCheck(name) {
	var problem = authUsernameProblem(name)
	if (problem) return Promise.resolve(problem)
	var client = getAuthClient()
	if (client === null) return Promise.resolve(null)
	return client.rpc("username_check", { p_name: authUsernameNormalize(name) })
		.then(function (res) { return res.error ? null : (res.data || null) })
		.catch(function () { return null })
}

// What a failed username save or sign-up should say.
function authUsernameError(err) {
	var m = String((err && err.message) || err || "")
	var low = m.toLowerCase()
	if (low.indexOf("duplicate") > -1 || low.indexOf("unique") > -1 || low.indexOf("already taken") > -1) return "That username is already taken."
	if (low.indexOf("database error saving new user") > -1) return "That username can't be used - it may already be taken. Please try another."
	if (/^(username: )?(choose a username|use between|use letters|start and end|do not put|that name is reserved|a username is required)/i.test(m)) {
		return m.replace(/^username: /i, "")
	}
	return null
}

// ---- error messages ---------------------------------------------------
//
// Supabase deliberately returns the same message for a wrong password and an
// unknown email so the endpoint cannot be used to discover which addresses are
// registered. Keeping that behaviour rather than splitting the two apart.

function authFriendlyError(err) {
	if (!err) return "Something went wrong. Please try again."
	var m = (err.message || String(err)).toLowerCase()

	if (m.indexOf("invalid login credentials") > -1) return "That email and password do not match an account."
	if (m.indexOf("email not confirmed") > -1) return "Please confirm your email first. Check your inbox for the verification link."
	if (m.indexOf("user already registered") > -1 || m.indexOf("already been registered") > -1) return "An account with that email already exists. Try signing in instead."
	if (m.indexOf("password should be") > -1) return "That password is too short."
	if (m.indexOf("rate limit") > -1 || m.indexOf("too many requests") > -1) return "Too many attempts. Please wait a minute and try again."
	if (m.indexOf("failed to fetch") > -1 || m.indexOf("networkerror") > -1) return "Could not reach the server. Check your connection."
	if (m.indexOf("token has expired") > -1 || m.indexOf("invalid token") > -1) return "That link has expired. Please request a new one."
	if (m.indexOf("captcha") > -1) return "The bot check did not pass. Reload the page and try again. If you use an ad blocker, allow challenges.cloudflare.com for this site."
	var u = authUsernameError(err)
	if (u) return u
	return err.message || "Something went wrong. Please try again."
}

// ---- profile ----------------------------------------------------------

// Reads the caller's profile row. RLS restricts this to their own row, so no
// user id needs to be trusted from the client.
function syncProfile() {
	var client = getAuthClient()
	if (client === null || authUser === null) return Promise.resolve(null)

	return client.from("profiles").select("*").eq("id", authUser.id).maybeSingle()
		.then(function (res) {
			if (res.error) throw res.error
			authProfile = res.data
			if (typeof renderAuthNav === "function") renderAuthNav()
			return authProfile
		})
}

function updateProfile(fields) {
	var client = getAuthClient()
	if (client === null || authUser === null) return Promise.reject(new Error("Not signed in"))
	// id is not taken from the form; RLS also pins the row to auth.uid()
	return client.from("profiles").update(fields).eq("id", authUser.id).select().single()
		.then(function (res) {
			if (res.error) throw res.error
			authProfile = res.data
			if (typeof renderAuthNav === "function") renderAuthNav()
			return authProfile
		})
}

// Display name preference: chosen username, then Discord name, then the local
// part of the email. Never renders the full address in the nav.
function authDisplayName() {
	if (authProfile && authProfile.username) return authProfile.username
	if (authProfile && authProfile.discord_username) return authProfile.discord_username
	if (authUser && authUser.email) return authUser.email.split("@")[0]
	return "Account"
}

// An uploaded picture wins over the one Discord supplies: it is the one the
// user chose here, deliberately.
//
// avatar_url was missing from this entirely, which is why an upload showed up
// on the leaderboard - that reads the profile row directly - and nowhere else
// in the app.
function authAvatarUrl() {
	if (authProfile && authProfile.avatar_url) return authProfile.avatar_url
	if (authProfile && authProfile.discord_avatar) return authProfile.discord_avatar
	return null
}

// ---- actions ----------------------------------------------------------

// Supabase can be set to refuse sign-up, sign-in, password-reset and resend
// requests that carry no Turnstile token (Authentication -> Attack Protection).
// On pages that load auth/captcha.js this fetches the token and hands it to
// the request; on pages that do not, the request goes out without one. The
// token is single-use, so the widget is reset after every attempt, succeed or
// fail. The server decides: nothing here can refuse a request on its own.
function authWithCaptcha(send) {
	var token = (typeof captchaGetToken === "function") ? captchaGetToken() : Promise.resolve(undefined)
	return token.then(function (t) {
		return send(t).then(function (res) {
			if (typeof captchaConsume === "function") captchaConsume()
			if (res.error) throw res.error
			return res.data
		}, function (err) {
			if (typeof captchaConsume === "function") captchaConsume()
			throw err
		})
	})
}

// A sign-in this browser started itself. The new site's synced stores (birth
// details, goals, calculator history: src/lib/local-owner.ts) only adopt what
// was made here while signed out when a sign-in started here within the last
// day, so a sign-in link someone else sent cannot carry this browser's copy
// into their account.
function authNoteSignInIntent() {
	try { window.localStorage.setItem("cyphers.signin.intent.v1", String(Date.now())) } catch (e) {}
}

// The username travels in the sign-up's user metadata; the database writes
// it to the new profile and refuses the sign-up if it is missing, invalid or
// taken (handle_new_user).
function authSignUp(email, password, username) {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	authNoteSignInIntent()
	return authWithCaptcha(function (captchaToken) {
		return client.auth.signUp({
			email: String(email).trim(),
			password: password,
			options: {
				emailRedirectTo: authSiteUrl("login.html"),
				data: { username: authUsernameNormalize(username) },
				captchaToken: captchaToken
			}
		})
	})
}

function authSignIn(email, password) {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	authNoteSignInIntent()
	return authWithCaptcha(function (captchaToken) {
		return client.auth.signInWithPassword({
			email: String(email).trim(),
			password: password,
			options: { captchaToken: captchaToken }
		})
	})
}

// Discord sign-in. The client secret lives in Supabase, never in this page:
// the browser is redirected to Discord, Discord returns a code to Supabase, and
// Supabase performs the token exchange server-side.
function authSignInWithDiscord() {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	authNoteSignInIntent()
	return client.auth.signInWithOAuth({
		provider: "discord",
		options: {
			redirectTo: authSiteUrl("index.html"),
			scopes: "identify email"
		}
	}).then(function (res) {
		if (res.error) throw res.error
		return res.data
	})
}

// Links Discord to the account that is already signed in, rather than creating
// a second one. Supabase refuses to link an identity that already belongs to a
// different user, which is what makes this safe.
function authLinkDiscord() {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	if (!client.auth.linkIdentity) return Promise.reject(new Error("This Supabase version does not support identity linking."))
	return client.auth.linkIdentity({
		provider: "discord",
		options: { redirectTo: authSiteUrl("index.html") }
	}).then(function (res) {
		if (res.error) throw res.error
		return res.data
	})
}

// Google sign-in, the same shape as Discord: the client secret lives in
// Supabase, Google returns a code to Supabase, and Supabase does the token
// exchange server-side. Google supplies openid, email and profile by default,
// which is all the calculator needs.
function authSignInWithGoogle() {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	authNoteSignInIntent()
	return client.auth.signInWithOAuth({
		provider: "google",
		options: {
			redirectTo: authSiteUrl("index.html")
		}
	}).then(function (res) {
		if (res.error) throw res.error
		return res.data
	})
}

// Links Google to the account that is already signed in, rather than creating
// a second one (see authLinkDiscord).
function authLinkGoogle() {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	if (!client.auth.linkIdentity) return Promise.reject(new Error("This Supabase version does not support identity linking."))
	return client.auth.linkIdentity({
		provider: "google",
		options: { redirectTo: authSiteUrl("index.html") }
	}).then(function (res) {
		if (res.error) throw res.error
		return res.data
	})
}

function authSignOut() {
	var client = getAuthClient()
	if (client === null) return Promise.resolve()
	return client.auth.signOut().then(function () {
		authApplyUser(null)
	})
}

function authRequestPasswordReset(email) {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	return authWithCaptcha(function (captchaToken) {
		return client.auth.resetPasswordForEmail(String(email).trim(), {
			redirectTo: authSiteUrl("reset-password.html"),
			captchaToken: captchaToken
		})
	})
}

function authUpdatePassword(newPassword) {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	return client.auth.updateUser({ password: newPassword }).then(function (res) {
		if (res.error) throw res.error
		return res.data
	})
}

function authResendVerification(email) {
	var client = getAuthClient()
	if (client === null) return Promise.reject(new Error("Authentication is not configured yet."))
	return authWithCaptcha(function (captchaToken) {
		return client.auth.resend({
			type: "signup",
			email: String(email).trim(),
			options: { emailRedirectTo: authSiteUrl("login.html"), captchaToken: captchaToken }
		})
	})
}

// ---- page guarding ----------------------------------------------------
//
// This is a convenience redirect, not a security boundary: anything a signed
// out visitor could reach by editing the URL is still just static markup. The
// real boundary is RLS, which stops the data being readable at all.

function requireAuth(redirectTo) {
	onAuthReady(function (user) {
		if (user === null) {
			window.location.replace((redirectTo || "login.html") + "?next=" + encodeURIComponent(window.location.pathname.split("/").pop()))
		}
	})
}

function redirectIfAuthed(target) {
	onAuthReady(function (user) {
		if (user !== null) window.location.replace(target || "index.html")
	})
}

// Only ever follow same-origin relative paths out of ?next=, so a crafted link
// cannot bounce a freshly signed-in user to another site.
function authNextTarget(fallback) {
	var next = new URLSearchParams(window.location.search).get("next")
	if (!next) return fallback
	if (/^[a-zA-Z0-9_\-]+\.html$/.test(next)) return next
	return fallback
}

$(document).ready(initAuth)
