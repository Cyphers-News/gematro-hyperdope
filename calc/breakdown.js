// ================= Word Breakdown & Cipher Chart ==================

function getSum(total, num) { // used to .reduce() array, adds all values
    return total + num;
}

function gemCalcModeLabel(curCipher) {
	if (optGemMultCharPos && curCipher.LetterCount > 0) return ' - x1 ... x'+curCipher.LetterCount
	else if (optGemMultCharPosReverse && curCipher.LetterCount > 0) return ' - x'+curCipher.LetterCount+' ... x1'
	return ""
}

// The breakdown box for a cipher that declares a `derivation` (see the cipher
// class, calc/gematria.js): instead of the letter/value grid, it shows the
// arithmetic the cipher's values came from -
//
//   ((133 - 97) = 36) / 9 = 4
//
// where 133 and 97 are the phrase in the two source ciphers. Those are read
// with calcGematria(), which is a pure read of cArr/vArr - it does not touch
// cp/cv/sumArr, so asking Standard and Alphanumeric Qabbala for a number here
// cannot disturb their own breakdowns.
//
// Returns null whenever the working cannot be shown honestly, and the caller
// then falls back to the ordinary grid:
//   * either source cipher is missing or is a wheel (symbol) cipher
//   * the arithmetic does not come out - see the check below
//
// That last one is the important one. The identity holds under the ordinary
// modes, including multiply-by-position, because those are linear and the
// factor of 9 divides straight back out. Rather than reason about which
// future mode might break it, this simply verifies the sum it is about to
// display and stands down if it does not match the real total.
function derivedBreakdownHtml(curCipher, phrase, total, RTLclass, tintClass, tintStyle, curCiphCol, cipherNameFooter) {
	var d = curCipher.derivation
	if (!d) return null

	var src = null, sub = null
	for (var i = 0; i < cipherList.length; i++) {
		if (cipherList[i].cipherName === d.from) src = cipherList[i]
		if (cipherList[i].cipherName === d.minus) sub = cipherList[i]
	}
	if (src === null || sub === null) return null
	if (src.wheelCipher || sub.wheelCipher) return null

	var a = src.calcGematria(phrase)
	var b = sub.calcGematria(phrase)
	if (typeof a !== "number" || typeof b !== "number") return null

	var diff = a - b
	var over = d.over || 1
	if (diff / over !== total) return null // working does not match the real sum

	var op = '<span class="BreakDerivOp">'
	var num = '<span class="BreakDerivNum" style="'+curCiphCol+'">'
	var o = ''
	o += '<div id="BreakTableContainer" class="'+RTLclass+tintClass+' BreakShort BreakDerivedBox"'+tintStyle+' onclick="breakdownBoxClick(event)">'
	o += '<div class="BreakDerivation">'

	if (over !== 1) {
		// ((798 - 132) = 666) / 9 = 74 - the difference is worth naming on its
		// own here, since it is the number the divide is about to consume
		o += op + '((</span>' + num + a + '</span>' + op + ' - </span>' + num + b + '</span>' +
			op + ') = </span>' + num + diff + '</span>' + op + ')</span>'
		o += op + ' / </span>' + num + over + '</span>'
	} else {
		// (798 - 132) = 666 - with nothing after it, restating the difference
		// as the result would just print 666 twice
		o += op + '(</span>' + num + a + '</span>' + op + ' - </span>' + num + b + '</span>' + op + ')</span>'
	}

	o += op + ' = </span><span class="BreakDerivResult" style="'+curCiphCol+'">' + total + '</span>'
	o += '</div>' + cipherNameFooter + '</div>'
	return o
}

function updateWordBreakdown(impName = breakCipher, impBool = false, chartUpd = true) { // false - preview temporary (hover), true - lock breakdown to a specific cipher
	var x, curCipher, curCiphCol, cSpot
	var o, acw, acl

	if (typeof applyCipherChartVisibility === "function") applyCipherChartVisibility()
	updateEnabledCipherCount()
	$("#BreakTableContainer").removeClass("hideValue") // unhide breakdown
	$("#BreakdownDetails").attr("style", "") // reset padding (gematria card)

	if (impBool == true) {
		breakCipher = impName // lock to a specific cipher
		// Deliberately does not touch the rain colour here any more. This runs
		// for every automatic re-selection too (e.g. updateTables() falling back
		// to "the first enabled cipher" after a toggle, or on initial load), not
		// just a deliberate click - so turning "follow cipher" on from here made
		// the rain colour drift on its own before the user had picked anything.
		// Follow-cipher is only ever turned on from its own checkbox, or by a
		// deliberate click on a cipher name (the .phraseGemCiphName click
		// handler in init-variables.js).

		// The Saved tab's live preview reads whichever cipher this just locked
		// in, so a cipher change made anywhere else keeps that number honest
		// without needing the Saved tab to be re-opened.
		if (typeof profilePreviewUpdate === "function") profilePreviewUpdate()
	}
		
	if (!optShowCipherChart) $("#ChartSpot").attr("style", "border: none;"); // reset gradient for cipher chart
	if (enabledCiphCount == 0 || breakCipher == "" && impName == "") {
		document.getElementById("BreakdownSpot").innerHTML = ""
		document.getElementById("ChartSpot").innerHTML = ""
		$("#ChartSpot").attr("style", "border: none;"); // reset gradient for cipher chart
		return;
	}

	for (x = 0; x < cipherList.length; x++) {
		if (cipherList[x].cipherName == impName) {
			cSpot = x
			if (chartUpd) updateCipherChart(cipherList[x])
			break
		}
	}
	curCipher = cipherList[cSpot]
	curCiphCol = (optColoredCiphers) ? 'color: hsl('+curCipher.H+' '+curCipher.S+'% '+curCipher.L+'% / 1)' : ''
	curGradCol = (optColoredCiphers) ? 'hsl('+curCipher.H+' '+curCipher.S+'% '+curCipher.L+'% / 0.2)' : 'hsl(0 0% 0% / 0.1)'

	// The classic look - gradient background, cypher name shown, no faint
	// blocks behind the letters/values - is the default; clicking the box
	// (toggleBreakdownTint(), bottom of file) switches to the plainer one
	// instead. Computed once here since both exit points below (the short-
	// phrase grid and the long-phrase one) need it.
	var tintClass = breakdownTintOn ? ' breakdownTinted' : ''
	var tintStyle = ''
	if (breakdownTintOn && optGradientCharts) {
		tintStyle = ' style="background: '+bgCol+' -webkit-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));' +
			'background: '+bgCol+' -o-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));' +
			'background: '+bgCol+' -moz-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));' +
			'background: '+bgCol+' linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));"'
	}
	var cipherNameFooter = breakdownTintOn ? '<div class="BreakCipherName" style="'+curCiphCol+'">' + curCipher.cipherName + gemCalcModeLabel(curCipher) + '</div>' : ''

	// tinted look drops the "=" entirely and reads as a standalone result
	var eqSign = breakdownTintOn ? '' : '<span class="BreakEqualsSign">=</span> '
	// short phrases take the cypher colour on the total too (set inline, same
	// as the letters) - long phrases keep it white, see .breakSumDark in css
	var sumColStyle = breakdownTintOn ? ' style="'+curCiphCol+'"' : ''
	// word sums run opposite the letters, so the two never carry the same
	// colour: long phrases have white letters, so their word sums take the
	// cypher colour instead (short phrases already have cypher-coloured
	// letters, so their word sums stay plain white - .BreakWordSum's default)
	var longWordSumStyle = breakdownTintOn ? ' style="'+curCiphCol+'"' : ''

	var leftToRightBreak = true
 	// if Hebrew Aleph is assigned in current cipher
	if (curCipher.cArr.indexOf(1488) > -1) {
		curCipher.calcBreakdown(sVal().replace(/[\u0591-\u05BD\u05BF-\u05C7]/g,"")) // remove Hebrew vowels, exclude dash
	}
 	// if Arabic Alef is assigned in current cipher
	if (curCipher.cArr.indexOf(1575) > -1) {
		curCipher.calcBreakdown(sVal().replace(/[\u0600-\u061F\u0640\u064B-\u066D\u06D4\u06D6-\u06ED\u06F0-\u06F9]/g,"")) // remove Arabic marks and non letter characters
	}
	// use right to left writing (Hebrew, Arabic)
	if (curCipher.cArr.indexOf(1488) > -1 || curCipher.cArr.indexOf(1575) > -1) {
		curCipher.cp.reverse(); curCipher.cv.reverse(); curCipher.sumArr.reverse() // right-to-left direction
		if (curCipher.WordCount > 1) {
			curCipher.cp.push(curCipher.cp.shift()) // remove first element and add to the end of array (space, used for word sum)
			curCipher.cv.push(curCipher.cv.shift())
		}
		leftToRightBreak = false
	} else { // left to right, use regular word breakdown
		curCipher.calcBreakdown(sVal()) // calculate breakdown for current phrase
	}

	if (curCipher.sumArr.length > 0) {

		// remember what this breakdown represents; the phrase box is cleared on
		// Enter, so exports cannot read it back from the input
		breakPhraseText = (optAllowPhraseComments) ? sValNoComments() : sVal()
		breakPhraseTotal = curCipher.sumArr.reduce(getSum)

		var oStart = ''; var o ='';

		var RTLclass = '';
		if (!leftToRightBreak) RTLclass = 'BreakRTL' // use different container padding for right to left direction

		if (optLetterWordCount == true) {
			if (curCipher.LetterCount > 1 || curCipher.LetterCount == 0) {acl = " letters, "} else {acl = " letter, "}
			if (curCipher.WordCount > 1) {acw = " words"} else {acw = " word"}
			oStart += '<div class="LetterCounts">' + curCipher.LetterCount + acl + curCipher.WordCount + acw + '</div>'
		}

		if (optCompactBreakdown == true) {
			var simplePhr = ""
			if (optAllowPhraseComments) {
				simplePhr = sValNoComments() // exclude text inside [...]
			} else {
				simplePhr = sVal() // display full phrase
			}
			oStart += '<div id="SimpleBreak">'
			oStart += '<span class="breakPhrase">' + escHtml(simplePhr) + '</span><span class="breakPhrase"> = </span><span class="breakSum">' + curCipher.sumArr.reduce(getSum) + ' </span>' // add all values in array
			oStart += '<span class="breakCipher"><font style="'+curCiphCol+'"> (' + curCipher.cipherName + gemCalcModeLabel(curCipher) + ')</font></span>'
		}

		// A derived cipher explains itself instead of listing letters - the
		// working IS the interesting part, and the per-letter values (-1, -1,
		// 1, 1, 4) say far less than seeing 133 - 97 come out as 36. Falls
		// through to the ordinary grid whenever the working cannot be shown
		// (see derivedBreakdownHtml).
		var derivedHtml = (optWordBreakdown == true && !curCipher.wheelCipher)
			? derivedBreakdownHtml(curCipher, breakPhraseText, breakPhraseTotal, RTLclass, tintClass, tintStyle, curCiphCol, cipherNameFooter)
			: null

		if (derivedHtml !== null) {
			// the leading </div> closes #SimpleBreak, opened in oStart above
			o += '</div>' + derivedHtml
			o = oStart + o // prepend phrase, word/letter count
		} else if (optWordBreakdown == true && !curCipher.wheelCipher && curCipher.cp.length <= chLimit ) { // character limit, calculated even if out of screen bounds
			var tdCount = 0; var wCount = 0;

			o += '</div><div id="BreakTableContainer" class="'+RTLclass+tintClass+' BreakShort"'+tintStyle+' onclick="breakdownBoxClick(event)"><table class="BreakTable">'
			o += '<tbody><tr>'

			if (leftToRightBreak) { // left to right
				for (x = 0; x < curCipher.cp.length; x++) {
					if (curCipher.cp[x] !== " ") {
						if (String(curCipher.cp[x]).substring(0, 3) == "num") {
							o += '<td class="BreakChar" style="'+curCiphCol+'">' + curCipher.cp[x].substring(3, curCipher.cp[x].length) + '</td>'
						} else {
							o += '<td class="BreakChar" style="'+curCiphCol+'">' + String.fromCharCode(curCipher.cp[x]) + '</td>'
						}
					} else {
						o += '<td class="BreakWordSum" rowspan="2">' + curCipher.sumArr[wCount] + '</td>'
						wCount++
					}
					tdCount++
				}
				o += '<td class="BreakPhraseSum" rowspan="2"'+sumColStyle+'>' + eqSign + curCipher.sumArr.reduce(getSum) + '</td>'
				o += '</tr><tr>'
				tdCount++
				for (z = 0; z < x; z++) {
					if (curCipher.cv[z] !== " ") {
						o += '<td class="BreakVal">' + curCipher.cv[z] + '</td>'
					}
				}
			} else { // right to left (Hebrew, Arabic)
				o += '<td class="BreakPhraseSum" rowspan="2"'+sumColStyle+'>' + eqSign + curCipher.sumArr.reduce(getSum) + '</td>'
				var curBreakWord = '' // current word, added to main 'o' string
				for (x = 0; x < curCipher.cp.length; x++) {
					if (curCipher.cp[x] !== " ") {
						if (String(curCipher.cp[x]).substring(0, 3) == "num") {
							curBreakWord += '<td class="BreakChar" style="'+curCiphCol+'">' + curCipher.cp[x].substring(3, curCipher.cp[x].length) + '</td>'
						} else {
							curBreakWord += '<td class="BreakChar" style="'+curCiphCol+'">' + String.fromCharCode(curCipher.cp[x]) + '</td>'
						}
					} else {
						curBreakWord = '<td class="BreakWordSum" rowspan="2">' + curCipher.sumArr[wCount] + '</td>' + curBreakWord // prepend word sum (displayed on the left)
						o += curBreakWord
						curBreakWord = ''
						wCount++
					}
					tdCount++
				}
				if (curCipher.WordCount == 1) o += curBreakWord // single word
				o += '</tr><tr>'
				tdCount++
				for (z = 0; z < x; z++) {
					if (curCipher.cv[z] !== " ") {
						o += '<td class="BreakVal">' + curCipher.cv[z] + '</td>'
					}
				}
			}
			o += '</tr></tbody></table>' + cipherNameFooter + '</div>'

			o = oStart + o // prepend phrase, word/letter count

		} else if (optWordBreakdown == true && !curCipher.wheelCipher && curCipher.cp.length > chLimit) { // breakdown for long phrases

			var wrdCount = 0; var z = 0;
			var breakArr = buildLongBreakdown(curCipher) // index of word in phraseBox, used to mark table end
			var curBreakRow = '' // current row, added to main 'o' string

			if (leftToRightBreak) { // left to right
				curBreakRow = '<table class="BreakTableRow" style="padding-top: 0.5em;"><tbody><tr>'
				for (x = 0; x < curCipher.cp.length; x++) {
					if (curCipher.cp[x] !== " ") {
						if (String(curCipher.cp[x]).substring(0, 3) == "num") {
							curBreakRow += '<td class="BreakChar" style="'+curCiphCol+'">' + curCipher.cp[x].substring(3, curCipher.cp[x].length) + '</td>'
						} else {
							curBreakRow += '<td class="BreakChar" style="'+curCiphCol+'">' + String.fromCharCode(curCipher.cp[x]) + '</td>'
						}
					} else { // show character values and word sum if space
						curBreakRow += '<td class="BreakWordSum" rowspan="2"'+longWordSumStyle+'>' + curCipher.sumArr[wrdCount] + '</td>'
						if (breakArr.indexOf(wrdCount) > -1 || wrdCount == curCipher.WordCount-1) { // include values for last word
							curBreakRow += '</tr><tr>'
							for (z; z < x; z++) {
								if (curCipher.cv[z] !== " ") {
									curBreakRow += '<td class="BreakValDark">' + curCipher.cv[z] + '</td>'
								}
							}
							curBreakRow += '</tr></tbody></table>'
							if (wrdCount !== curCipher.WordCount-1) curBreakRow += '<table class="BreakTableRow"><tbody><tr>'
						}
						wrdCount++
					}
				}
				if (curCipher.cp.indexOf(" ") == -1) { // show character values if one long word (has no " ")
					curBreakRow += '</tr><tr>'
					for (z; z < x; z++) {
						if (curCipher.cv[z] !== " ") {
							curBreakRow += '<td class="BreakValDark">' + curCipher.cv[z] + '</td>'
						}
					}
					curBreakRow += '</tr></tbody></table>'
				}
				o = '</div><div id="BreakTableContainer" class="'+RTLclass+tintClass+' BreakLong"'+tintStyle+' onclick="breakdownBoxClick(event)">' + curBreakRow
			} else { // right to left (Hebrew, Arabic)
				curBreakRow = '<table class="BreakTableRow"><tbody><tr>'
				if (curCipher.WordCount > 1) curBreakRow += '<td class="BreakWordSum" rowspan="2"'+longWordSumStyle+'>' + curCipher.sumArr[wrdCount] + '</td>'
				for (x = 0; x < curCipher.cp.length; x++) {
					if (curCipher.cp[x] !== " ") {
						if (String(curCipher.cp[x]).substring(0, 3) == "num") {
							curBreakRow += '<td class="BreakChar" style="'+curCiphCol+'">' + curCipher.cp[x].substring(3, curCipher.cp[x].length) + '</td>'
						} else {
							curBreakRow += '<td class="BreakChar" style="'+curCiphCol+'">' + String.fromCharCode(curCipher.cp[x]) + '</td>'
						}
					} else { // show character values and word sum if space or last character
						if (breakArr.indexOf(wrdCount) > -1 || wrdCount == curCipher.WordCount-1) { // include values for last word
							curBreakRow += '</tr><tr>'
							for (z; z < x; z++) {
								if (curCipher.cv[z] !== " ") {
									curBreakRow += '<td class="BreakValDark">' + curCipher.cv[z] + '</td>'
								}
							}
							curBreakRow += '</tr></tbody></table>'
							o = curBreakRow + o // prepend current row to main table
							if (wrdCount !== curCipher.WordCount-1) curBreakRow = '<table class="BreakTableRow"><tbody><tr>'
						}
						wrdCount++
						if (wrdCount !== curCipher.WordCount) curBreakRow += '<td class="BreakWordSum" rowspan="2"'+longWordSumStyle+'>' + curCipher.sumArr[wrdCount] + '</td>'
					}
				}
				if (curCipher.cp.indexOf(" ") == -1) { // show character values if one long word (has no " ")
					curBreakRow += '</tr><tr>'
					for (z; z < x; z++) {
						if (curCipher.cv[z] !== " ") {
							curBreakRow += '<td class="BreakValDark">' + curCipher.cv[z] + '</td>'
						}
					}
					curBreakRow += '</tr></tbody></table>'
					o = curBreakRow + o // prepend current row to main table
				}
				o = '</div><div id="BreakTableContainer" class="'+RTLclass+tintClass+' BreakLong"'+tintStyle+' onclick="breakdownBoxClick(event)"><div style="padding: 0.25em"></div>' + o // prepend opening div, include padding
			}
			o = oStart + o // prepend phrase, word/letter count
			if (optCompactBreakdown == true) {
				// Tags whichever row ends up last so the total can share its line
				// (styles.css: .BreakTableRowLast switches from block to inline-
				// table) instead of always dropping to a new row of its own - a
				// plain string search rather than tracking it through the LTR/RTL
				// branches above, since both funnel through this one join point
				// regardless of which one actually built the last row.
				var lastRowMark = 'class="BreakTableRow"'
				var lastRowAt = o.lastIndexOf(lastRowMark)
				if (lastRowAt !== -1) o = o.slice(0, lastRowAt) + 'class="BreakTableRow BreakTableRowLast"' + o.slice(lastRowAt + lastRowMark.length)
				// total and cypher name stay paired on the same line at the bottom of
				// the box - sharing the last row's line when there's room, dropping to
				// a line of their own together when there isn't (never separately)
				o += '<div id="BreakSumLong">' + eqSign + '<span class="breakSumDark">' + curCipher.sumArr.reduce(getSum) + '</span>' + (breakdownTintOn ? ' <span class="breakCipher" style="'+curCiphCol+'">' + curCipher.cipherName + gemCalcModeLabel(curCipher) + '</span>' : '') + '</div></div>'
			} else {
				o += '<div style="padding: 0.5em"></div>'
			}
		}
	} else if (curCipher.derivation && optWordBreakdown == true && !curCipher.wheelCipher) {
		// Nothing typed yet. Every other cipher has nothing to say at this point
		// - an empty grid of letters is just an empty box - but a derived one
		// still has its shape to show, and ((0 - 0) = 0) / 9 = 0 reads as "this
		// is what this cipher does", which is worth more than blank space while
		// the phrase box is empty.
		//
		// No letter/word counter or phrase line above it: there is no phrase to
		// count, so the box stands on its own.
		o = derivedBreakdownHtml(curCipher, "", 0, "", tintClass, tintStyle, curCiphCol, cipherNameFooter)
		if (o === null) o = ""
	} else {
		o = ""
	}

	document.getElementById("BreakdownSpot").innerHTML = o

	if (curCipher.sumArr.length > 0 && optCompactBreakdown == false) { // include plain phrase inside breakdown chart 
		var simplePhr = ""
		if (optAllowPhraseComments) {
			simplePhr = sValNoComments() // exclude text inside [...]
		} else {
			simplePhr = sVal() // display full phrase
		}
		var chartClass = 'SimpleBreakChart'
		if (curCipher.cp.length > chLimit) chartClass = 'SimpleBreakChartLong'
		o = '<tr><td colspan=' + tdCount + '>'
		o += '<div class="'+chartClass+'"><span class="breakPhraseChart">' + escHtml(simplePhr) + ' = ' + curCipher.sumArr.reduce(getSum) + ' </span>' // add all values in array
		o += '<span class="breakPhraseChartCiphName" style="'+curCiphCol+'">(' + curCipher.cipherName + gemCalcModeLabel(curCipher) + ')</span></div></td></tr>'
		$('#BreakTableContainer').prepend(o) // insert in the beginning of the table
	}

}

// The classic gradient-background look is on by default; clicking empty
// space in the box (not a letter/value/sum - see breakdownBoxClick() below)
// switches to the plainer, block-free one instead. Persists across re-
// renders (every keystroke rebuilds this box), so the state survives typing.
var breakdownTintOn = true

// #BreakTableContainer's onclick. A per-cell click (a letter, a value, a
// word sum) toggles that cell's own .highlightCipherTable flag - a much
// older feature (init-variables.js, ".ChartVal, .BreakChar, .BreakVal,
// .BreakValDark, .BreakWordSum") that stopped working once the container
// itself gained an onclick: that handler is registered on <body> and only
// fires once the click's bubble reaches it, but toggleBreakdownTint()
// rebuilds this whole box synchronously on the way there, so the bubble
// never arrives. Handling both cases in one place, keyed off the actual
// click target, sidesteps that ordering problem entirely instead of
// fighting it with stopPropagation().
function breakdownBoxClick(event) {
	var cellClasses = ["BreakChar", "BreakVal", "BreakValDark", "BreakWordSum"]
	var t = event.target
	for (var i = 0; i < cellClasses.length; i++) {
		if (t.classList.contains(cellClasses[i])) {
			t.classList.toggle("highlightCipherTable")
			return
		}
	}
	toggleBreakdownTint()
}

function toggleBreakdownTint() {
	breakdownTintOn = !breakdownTintOn
	updateWordBreakdown(breakCipher, false, false) // repaint with the new state
}

function buildLongBreakdown(curCipher) {
	var i;
	var newLine = true; words = 0; n = "";
	var breakArr = []; var widthCount = 0;

	for (i = 0; i < curCipher.cv.length; i++) {
		if (curCipher.cv[i] !== " ") {
			if (n == "") {n = i}
			if (curCipher.cv[i] > 99) {
				widthCount += 1.5
			} else {
				widthCount++
			}
			if (widthCount > maxRowWidth && newLine == false) {
				breakArr.push(words - 1)
				widthCount = 0
				i = n - 1
				newLine = true
			}
		} else {
			widthCount += 2
			words++
			n = ""
			newLine = false
		}
	}
	return breakArr
}

function updateCipherChart(curCipher) {
	if (typeof applyCipherChartVisibility === "function") applyCipherChartVisibility()

	if (optShowCipherChart == false) {
		document.getElementById("ChartSpot").innerHTML = ""
		return
	}

	curCiphCol = (optColoredCiphers) ? 'color: hsl('+curCipher.H+' '+curCipher.S+'% '+curCipher.L+'% / 1)' : ''
	curCiphFaintCol = (optColoredCiphers) ? 'color: hsl('+curCipher.H+' '+curCipher.S+'% '+curCipher.L+'% / 0.25)' : ''
	curGradCol = (optColoredCiphers) ? 'hsl('+curCipher.H+' '+curCipher.S+'% '+curCipher.L+'% / 0.2)' : 'hsl(0 0% 0% / 0.1)'

	var o = 'background: var(--body-bg-accent);'
	if (optGradientCharts) {
		o = 'background: '+bgCol+' -webkit-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));'
		o += 'background: '+bgCol+' -o-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));'
		o += 'background: '+bgCol+' -moz-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));'
		o += 'background: '+bgCol+' linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));'
	}
	o += 'min-height: 166px;' // avoid layout shift when Agrippa ciphers are active
	o += 'margin-top: 1em;'
	o += 'margin-bottom: 0.5em;'
	o += 'padding: 0.8em;'
	$("#ChartSpot").attr("style", o);

	o = '<table id="ChartTable">'
	o += '<tbody>'

	// one column per cipher unit, not per cArr entry - see cipher.chartChars()
	var chartCh = curCipher.chartChars()

	o += '<tr>'
	o += '<td id="spaceChartBtn" style="font-size: 150%; font-weight: 500; '+curCiphFaintCol+'">-</td>' // Space
	o += '<td id="capsNameChartBtn" colspan="' + (Math.ceil(chartCh.length / 2) - 2) + '">'
	o += '<font style="font-size: 150%; font-weight: 500; '+curCiphCol+'">' + curCipher.cipherName + '</font>'
	o += '</td>'
	o += '<td id="backspaceChartBtn" style="font-size: 150%; font-weight: 500; '+curCiphFaintCol+'">&#8592;</td>' // Backspace
	o += '</tr><tr>'

	var halfL = chartCh.length / 2
	for (var x = 0; x < chartCh.length; x++) {
		if (x - halfL == 0 || x - halfL == 0.5) {
			o += '</tr><tr>'
			for (var y = 0; y < x; y++) { // 2nd row (values)
				o += '<td class="ChartVal">' + curCipher.vArr[y] + '</td>'
			}
			o += '</tr><tr>'
		}
		o += (showCapsCipherChart && !curCipher.caseSensitive) ? '<td class="ChartChar" font style="'+curCiphCol+'">' + chartCh[x].toUpperCase() + '</td>' : '<td class="ChartChar" font style="'+curCiphCol+'">' + chartCh[x] + '</td>'
	}
	if (chartCh.length % 2 == 1) { o += '<td class="ChartChar" font style="'+curCiphCol+'"></td>' } // empty character cell to make even rows
	o += '</tr><tr>'
	for (y; y < x; y++) {
		o += '<td class="ChartVal">' + curCipher.vArr[y] + '</td>' // 4th row (values)
	}
	if (chartCh.length % 2 == 1) { o += '<td class="ChartVal"></td>' } // empty value cell to make even rows
	o += '</tr></tbody></table>'

	document.getElementById("ChartSpot").innerHTML = o
	fitCipherChart()
}

// Wide ciphers (Capitals Added has 52 characters) overflow a phone screen, and
// the container's answer was a horizontal scrollbar. Scale the table down to
// fit instead, so the whole chart is visible without dragging. Desktop is
// untouched: the scale only drops below 1 when the table is genuinely too wide.
function fitCipherChart() {
	var table = document.getElementById("ChartTable")
	var spot = document.getElementById("ChartSpot")
	if (table === null || spot === null) return

	table.style.zoom = ""

	// #ChartSpot is sized by its content, so measuring it just returns the
	// overflowing width. The visible width is the scroll container around it.
	var scroller = document.getElementById("ChartSpotScroll")
	var avail = (scroller !== null ? scroller.clientWidth : spot.clientWidth)

	// Measured rather than assumed. This was hardcoded to 24, but the padding
	// is in em and lands on 24.32 plus the border, so the chart was left a
	// couple of pixels too wide and the scrollbar never went away - the fit
	// looked like it had failed even when the right scale had been applied.
	var cs = window.getComputedStyle(spot)
	avail -= parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
	avail -= parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)
	avail -= 2 // rounding headroom

	var natural = table.scrollWidth
	if (avail <= 0 || natural <= avail) return

	// zoom rather than transform: a transformed element keeps its original
	// layout box, so the container would still report an overflow and keep its
	// scrollbar. zoom reflows, so the row genuinely shrinks to fit.
	//
	// The floor was 0.55, which the widest charts - Alphanumeric Satanic at 62
	// cells, the 52-cell capitals ciphers - need to go under on a phone. Being
	// small but whole beats being cut in half and swiped sideways, so on a
	// narrow screen the chart is allowed to shrink further.
	var floor = (window.innerWidth <= 911) ? 0.34 : 0.55
	var scale = Math.max(floor, avail / natural)
	table.style.zoom = scale.toFixed(3)
}

function updateCipherChartGemCard(impName = breakCipher) {
	if (typeof applyCipherChartVisibility === "function") applyCipherChartVisibility()

	if (optShowCipherChart == false) {
		document.getElementById("ChartSpot").innerHTML = ""
		return
	}

	var cSpot
	for (x = 0; x < cipherList.length; x++) {
		if (cipherList[x].cipherName == impName) { cSpot = x; break; }
	}
	curCipher = cipherList[cSpot]

	curCiphCol = (optColoredCiphers) ? 'color: hsl('+curCipher.H+' '+curCipher.S+'% '+curCipher.L+'% / 1)' : ''
	curGradCol = (optColoredCiphers) ? 'hsl('+curCipher.H+' '+curCipher.S+'% '+curCipher.L+'% / 0.2)' : 'hsl(0 0% 0% / 0.1)'

	// gradient table background based on cipher color
	o = '<table id="ChartTable" style="background: var(--body-bg-accent);">'
	if (optGradientCharts) {
		o = '<table id="ChartTable" style="background: '+bgCol+' -webkit-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));'
		o += 'background: '+bgCol+' -o-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));'
		o += 'background: '+bgCol+' -moz-linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));'
		o += 'background: '+bgCol+' linear-gradient(0deg,'+curGradCol+', rgba(0,0,0,0.0));">'
	}
	o += '<tbody><tr>'

	// one column per cipher unit, not per cArr entry - see cipher.chartChars()
	var chartCh = curCipher.chartChars()

	o += '<td colspan="' + chartCh.length + '">'
	o += '<font style="font-size: 150%; font-weight: 500; '+curCiphCol+'">' + curCipher.cipherName + '</font>'
	o += '</td></tr><tr>'

	var halfL = chartCh.length / 2
	for (var x = 0; x < chartCh.length; x++) {
		if (x - halfL == 0 || x - halfL == 0.5) {
			o += '</tr><tr>'
			for (var y = 0; y < x; y++) { // 2nd row (values)
				o += '<td class="ChartVal">' + curCipher.vArr[y] + '</td>'
			}
			o += '</tr><tr>'
		}
		o += '<td class="ChartChar" font style="'+curCiphCol+'">' + chartCh[x] + '</td>'
	}
	if (chartCh.length % 2 == 1) { o += '<td class="ChartChar" font style="'+curCiphCol+'"></td>' } // empty character cell to make even rows
	o += '</tr><tr>'
	for (y; y < x; y++) {
		o += '<td class="ChartVal">' + curCipher.vArr[y] + '</td>' // 4th row (values)
	}
	if (chartCh.length % 2 == 1) { o += '<td class="ChartVal"></td>' } // empty value cell to make even rows
	o += '</tr></tbody></table>'

	document.getElementById("ChartSpot").innerHTML = o
	$("#ChartTable").addClass("borderCipherTable") // cipher chart with borders

	o = 'border: none;' // clear div gradient background, remove border
	o += 'margin-top: 1em;'
	o += 'margin-bottom: 0.5em;'
	o += 'padding: 0.4em;'
	$("#ChartSpot").attr("style", o)
}
