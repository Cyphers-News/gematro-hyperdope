// ========================= Local Storage ==========================

function saveCalcSettingsLocalStorage(saveDef = false) {
	var calcSetStr = exportCiphersDB(true) // export all ciphers
	if (!saveDef) {
		window.localStorage.setItem('userCalcSettings', calcSetStr);
		displayCalcNotification("Settings were saved!", 1500)
	} else {
		if (window.localStorage.getItem('defCalcSettings') === null) {
			window.localStorage.setItem('defCalcSettings', calcSetStr);
		}
	}
}

function restoreCalcSettingsLocalStorage(silentMode = false) {
	var userSettings = window.localStorage.getItem('userCalcSettings')
	var defaultSettings = window.localStorage.getItem('defCalcSettings')

	if (userSettings === null) {
		if (typeof defaultSettings === "string" && defaultSettings.length > 0) {
			sItem = "defCalcSettings" // restore default settings if no user settings found
		} else { return }
	} else {
		sItem = "userCalcSettings" // restore user settings
	}
	return applyCalcSettingsString(window.localStorage.getItem(sItem), silentMode)
}

// Find the options array boundary without treating brackets inside JSON strings
// as delimiters. JSON.parse remains responsible for validating the contents.
function calcOptionsJson(file) {
	var match = /calcOptions =\s*\[/.exec(file)
	if (match === null) return null
	var start = match.index + match[0].length - 1
	var depth = 0, inString = false, escaped = false
	for (var i = start; i < file.length; i++) {
		var ch = file[i]
		if (inString) {
			if (escaped) escaped = false
			else if (ch === "\\") escaped = true
			else if (ch === '"') inString = false
		} else if (ch === '"') inString = true
		else if (ch === "[") depth++
		else if (ch === "]" && --depth === 0) return file.slice(start, i + 1)
	}
	return null
}

// Applies a settings blob in the format produced by exportCiphersDB(true).
// Split out of restoreCalcSettingsLocalStorage so the saved-workspace feature
// can reuse exactly the same import path rather than duplicating it.
//
// Both halves of a settings blob are parsed as data, never executed. The
// ciphers go through ciphersFromListBody() and the options through
// importCalcOptions(), which checks each name against calcOptionsArr and
// keeps every value to its option's type (numbers stay numbers). Neither
// runs code from the file, so an imported settings file is inert even when it
// came from somebody else.
function applyCalcSettingsString(file, silentMode = false, strictRestore = false) {
	if (typeof file !== "string" || file.length === 0) return false

	var calcOpt = calcOptionsJson(file) // same boundary for preflight and import
	var restoredCiphers = null
	if (strictRestore) {
		// Cloud sync must not bless a partial import as a successful restore:
		// its next save would replace the unreadable parts with local defaults.
		// Preflight both blocks before mutating the calculator. Local imports
		// retain their existing best-effort behavior.
		if (calcOpt === null || !isJsonString(calcOpt) || !Array.isArray(JSON.parse(calcOpt))) return false
		if (JSON.parse(calcOpt).some(function (line) {
			if (typeof line !== "string") return true
			var eq = line.indexOf(" = ")
			return eq < 1 || calcOptionNames().indexOf(line.slice(0, eq)) === -1 || !isJsonString(line.slice(eq + 3))
		})) return false
		var body = file.match(/(?<=cipherList = \[)[\s\S]+/m)
		if (body === null) return false
		body = body[0].replace(/(\t|  +|\r|\n)/g, "").slice(10,-1)
		restoredCiphers = ciphersFromListBody(body)
		if (restoredCiphers.length === 0 || restoredCiphers.length !== body.split(",new cipher").length) return false
	}
	if (calcOpt !== null) {
		// Parsed as-is rather than having its whitespace stripped first. JSON.parse
		// already ignores the formatting between tokens, and the strip reached
		// inside the values too - a caption written "two  spaces" came back as
		// "two spaces". Harmless while options never restored; not once they do.
		calcOptMatch = calcOpt
		if (isJsonString(calcOptMatch)) {
			importCalcOptions(JSON.parse(calcOptMatch)) // load user options
		} else {
			// Skipping this quietly is how a malformed options block went unnoticed
			// for so long: ciphers restored, every option silently did not. Blobs
			// written before the exporter was fixed still land here, and are
			// replaced the next time settings are saved.
			console.warn("Settings restored without options: the calcOptions block did not parse.")
		}
	}

	var ciph = file.match(/(?<=cipherList = \[)[\s\S]+/m) // match after "cipherList = [" till end of file, multiple line regex - [\s\S]+
	if (ciph === null) return false // not a settings blob, leave the app alone
	file = ciph[0].replace(/(\t|  +|\r|\n)/g, "").slice(10,-1) // remove tabs, consequtive spaces, line breaks - "new cipher" at start, last bracket
	ciph = file.split(",new cipher") // split string into array

	cipherList = []; cCat = []; defaultCipherArray = [] // clear arrays with previously defined ciphers, categories, default ciphers
	// Parsed as JSON and type-checked, never executed. See the security note
	// above ciphersFromListBody() in gematria.js.
	cipherList = restoredCiphers || ciphersFromListBody(file)
	// a stored blob only knows the ciphers that existed when it was saved, so
	// anything shipped since is added back before ordering runs
	if (typeof mergeBuiltinCiphers === "function") mergeBuiltinCiphers()
	// a restored workspace arrives in whatever order it was saved in, so category
	// grouping, blank-category cleanup and alphabetical sorting are reapplied here
	if (typeof applyCipherOrdering === "function") applyCipherOrdering()
	document.getElementById("calcOptionsPanel").innerHTML = "" // clear menu panel
	initCalc(false, true) // reinit, keeping the cipher selection just restored
	updateTables() // update tables
	updateInterfaceColor(true) // update interface color (first run)
	// a restored blob can carry a picked rain colour, which drives the backdrop
	if (typeof coderainApplyBackdrop === "function") coderainApplyBackdrop()
	if (userDBlive.length !== 0) { // restore controls if live database is loaded
		$("#queryDBbtn").removeClass("hideValue") // display query button
		$("#clearDBqueryBtn").removeClass("hideValue") // clear button
		$("#unloadDBBtn").removeClass("hideValue") // unload database button
		$("#btn-export-db-query").removeClass("hideValue") // export button
		$("#liveDBOption").addClass("hideValue") // hide "Live Database Mode"
	}

	if (!silentMode) {
		displayCalcNotification("Settings were restored!", 1500)
	}
	return true
}

function clearCalcSettingsLocalStorage() {
	if (window.localStorage.getItem('userCalcSettings') === null) {
		window.localStorage.clear() // clear all localStorage
		displayCalcNotification("localStorage was cleared!", 1500)
		return
	}
	window.localStorage.removeItem('userCalcSettings');
	displayCalcNotification("Settings were cleared!", 1500)
	return
}