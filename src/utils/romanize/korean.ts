// Korean romanization, bundled so it needs no download.
// Ported from aromanize-js 0.1.5 (https://github.com/fajarchandra/aromanize-js), the
// "rr-translit" (Revised Romanization Transliteration) rules and hangulToLatin, which is what
// Spicy Lyrics' aromanize@1.0.0 build runs. Only those rules and that function are kept.
//
// MIT License
// Copyright (c) 2017 Fajar Chandra
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files (the "Software"), to deal in the Software without restriction,
// including without limitation the rights to use, copy, modify, merge, publish, distribute,
// sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all copies or
// substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
// NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
// OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
// CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

// Leading consonants (choseong, U+1100 block).
const CHO: Record<string, string> = {
	'ᄀ': 'g', 'ᄁ': 'kk',
	'ᄂ': 'n',
	'ᄃ': 'd', 'ᄄ': 'tt',
	'ᄅ': 'l',
	'ᄆ': 'm',
	'ᄇ': 'b', 'ᄈ': 'pp',
	'ᄉ': 's', 'ᄊ': 'ss',
	'ᄋ': '',
	'ᄌ': 'j', 'ᄍ': 'jj',
	'ᄎ': 'ch',
	'ᄏ': 'k',
	'ᄐ': 't',
	'ᄑ': 'p',
	'ᄒ': 'h'
}

// Vowels (jungseong, from U+1161).
const JUNG: Record<string, string> = {
	'ᅡ': 'a', 'ᅢ': 'ae', 'ᅣ': 'ya', 'ᅤ': 'yae',
	'ᅥ': 'eo', 'ᅦ': 'e', 'ᅧ': 'yeo', 'ᅨ': 'ye',
	'ᅩ': 'o', 'ᅪ': 'oa', 'ᅫ': 'oae', 'ᅬ': 'oi', 'ᅭ': 'yo',
	'ᅮ': 'u', 'ᅯ': 'ueo', 'ᅰ': 'ue', 'ᅱ': 'ui', 'ᅲ': 'yu',
	'ᅳ': 'eu', 'ᅴ': 'eui', 'ᅵ': 'i'
}

// Final consonants (jongseong, from U+11A8), alone or followed by the next syllable's leading consonant.
const JONG: Record<string, string> = {
	'ᆨ': 'g', 'ᆨᄋ': 'g-',
	'ᆩ': 'kk', 'ᆩᄋ': 'kk-',
	'ᆪ': 'gs', 'ᆪᄋ': 'gs-', 'ᆪᄉ': 'gs-s',
	'ᆫ': 'n', 'ᆫᄋ': 'n-',
	'ᆬ': 'nj', 'ᆬᄋ': 'nj-', 'ᆬᄌ': 'nj-j',
	'ᆭ': 'nh', 'ᆭᄋ': 'nh-',
	'ᆮ': 'd', 'ᆮᄋ': 'd-',
	'ᆯ': 'l', 'ᆯᄋ': 'l-',
	'ᆰ': 'lg', 'ᆰᄋ': 'lg-',
	'ᆱ': 'lm', 'ᆱᄋ': 'lm-',
	'ᆲ': 'lb', 'ᆲᄋ': 'lb-',
	'ᆳ': 'ls', 'ᆳᄋ': 'ls-', 'ᆳᄉ': 'ls-s',
	'ᆴ': 'lt', 'ᆴᄋ': 'lt-',
	'ᆵ': 'lp', 'ᆵᄋ': 'lp-',
	'ᆶ': 'lh', 'ᆶᄋ': 'lh-',
	'ᆷ': 'm', 'ᆷᄋ': 'm-',
	'ᆸ': 'b', 'ᆸᄋ': 'b-',
	'ᆹ': 'bs', 'ᆹᄋ': 'bs-', 'ᆹᄉ': 'bs-s',
	'ᆺ': 's', 'ᆺᄋ': 's-', 'ᆺᄊ': 's-ss',
	'ᆻ': 'ss', 'ᆻᄋ': 'ss-', 'ᆻᄉ': 'ss-s',
	'ᆼ': 'ng', 'ᆼᄋ': 'ng-',
	'ᆽ': 'j', 'ᆽᄋ': 'j-', 'ᆽᄌ': 'j-j',
	'ᆾ': 'ch', 'ᆾᄋ': 'ch-',
	'ᆿ': 'k', 'ᆿᄋ': 'k-',
	'ᇀ': 't', 'ᇀᄋ': 't-',
	'ᇁ': 'p', 'ᇁᄋ': 'p-',
	'ᇂ': 'h', 'ᇂᄋ': 'h-'
}

const isChoseong = (char: string) => {
	const code = char.charCodeAt(0)
	return code >= 0x1100 && code <= 0x1112
}

// Splits a precomposed Hangul syllable into its jamo; any other character comes back as it is.
function decompose(text: string, index: number): string {
	const syllable = text.charCodeAt(index) - 0xAC00
	if (!Number.isNaN(syllable) && syllable >= 0 && syllable <= 11171) {
		return String.fromCharCode(Math.floor(syllable / 588) + 0x1100)
			+ String.fromCharCode(Math.floor(syllable % 588 / 28) + 0x1161)
			+ (syllable % 28 === 0 ? '' : String.fromCharCode(syllable % 28 + 0x11A7))
	}
	return text.charAt(index)
}

// Same output as aromanize's hangulToLatin(text, "rr-translit") with no hyphen argument.
export function romanizeKorean(text: string): string {
	let rom = ''
	let curr: string | null = null
	let skipJaeum = false
	for (let i = 0; i <= text.length; i++) {
		const next = decompose(text, i)

		if (curr !== null) {
			let res = ''

			if (!skipJaeum) res += CHO[curr.charAt(0)] ?? curr.charAt(0)
			skipJaeum = false

			if (curr.length > 1) {
				res += JUNG[curr.charAt(1)] ?? curr.charAt(1)
				if (curr.length === 2 && isChoseong(next.charAt(0))) res += ' '
			}

			if (curr.length > 2) {
				const withSyllable = JONG[curr.charAt(2) + next.charAt(0) + next.charAt(1)]
				const withConsonant = JONG[curr.charAt(2) + next.charAt(0)]
				if (withSyllable !== undefined) {
					res += withSyllable
					skipJaeum = true
				} else if (withConsonant !== undefined) {
					res += withConsonant
					skipJaeum = true
				} else {
					res += JONG[curr.charAt(2)] ?? curr.charAt(2)
					if (isChoseong(next.charAt(0))) res += ' '
				}
			}

			// The space marks a syllable break; with no hyphen requested it is removed.
			if (curr.length > 1) res = res.replace(' ', '')
			rom += res
		}

		curr = next
	}
	return rom
}
