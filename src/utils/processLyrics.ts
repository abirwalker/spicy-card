// Client-side romanization: mirrors Spicy Lyrics' ProcessLyrics.ts.
// Korean is bundled, Chinese comes from jsDelivr (Spicy Lyrics' CDN as the fallback), and Japanese
// still uses Spicy Lyrics' Kuromoji build: npm's kuromoji joins its dictionary URLs with path.join,
// which turns "https://" into "https:/" in the browser.

import Kuroshiro from 'kuroshiro'
import { romanizeKorean } from "./romanize/korean"
import * as KuromojiAnalyzer from './KuromojiAnalyzer'

// Chinese: the official pinyin 4.0.0 package from npm through jsDelivr (the CDN this extension already
// loads from), with Spicy Lyrics' copy as the fallback. Korean is bundled (utils/romanize/korean.ts).
const PINYIN_URL          = "https://cdn.jsdelivr.net/npm/pinyin@4.0.0/lib/umd/pinyin.js"
const PINYIN_FALLBACK_URL = "https://pkgs.spikerko.org/pinyin/pinyin@4.0.0.mjs"

const KanaTest    = /[\u3040-\u309F\u30A0-\u30FF]/  // hiragana/katakana
const KoreanTest  = /[\uAC00-\uD7AF\u1100-\u11FF]/  // hangul
const ChineseTest = /[\u4E00-\u9FFF]/               // CJK

// Kuroshiro: built on the first Japanese track, then reused. Building it downloads Kuromoji and its
// dictionary, so listeners who never play Japanese songs no longer pay for it at every start.
let romajiConverter: Kuroshiro | null = null
let romajiReady: Promise<void> | null = null

function getRomajiConverter(): Promise<Kuroshiro> {
	if (!romajiReady) {
		const converter = new Kuroshiro()
		romajiReady = converter.init(KuromojiAnalyzer).then(() => { romajiConverter = converter })
		// A failed load (offline, CDN down) is tried again on the next Japanese track.
		romajiReady.catch(() => { romajiReady = null })
	}
	return romajiReady.then(() => romajiConverter!)
}

export function detectCJKLanguage(response: any): "Japanese" | "Korean" | "Chinese" | undefined {
	let hasCJK = false

	for (const group of response.Content ?? []) {
		if (group.Type !== "Vocal") continue

		for (const s of group.Lead?.Syllables ?? []) {
			const t: string = s.Text ?? ""
			if (KanaTest.test(t))    return "Japanese"
			if (KoreanTest.test(t))  return "Korean"
			if (ChineseTest.test(t)) hasCJK = true
		}

		for (const bg of group.Background ?? []) {
			for (const s of bg.Syllables ?? []) {
				const t: string = s.Text ?? ""
				if (KanaTest.test(t))    return "Japanese"
				if (KoreanTest.test(t))  return "Korean"
				if (ChineseTest.test(t)) hasCJK = true
			}
		}

		const lt: string = group.Text ?? ""
		if (KanaTest.test(lt))    return "Japanese"
		if (KoreanTest.test(lt))  return "Korean"
		if (ChineseTest.test(lt)) hasCJK = true
	}

	for (const line of response.Lines ?? []) {
		const t: string = line.Text ?? ""
		if (KanaTest.test(t))    return "Japanese"
		if (KoreanTest.test(t))  return "Korean"
		if (ChineseTest.test(t)) hasCJK = true
	}

	return hasCJK ? "Chinese" : undefined
}

type PinyinFn = (text: string, options: { segment: boolean; group: boolean }) => string[][] | string

let pinyinLoad: Promise<PinyinFn> | null = null

// Adds a classic script tag, as the loader does for the extension itself, and resolves once it ran.
function loadScript(url: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const script = document.createElement("script")
		script.src = url
		script.async = true
		script.onload = () => resolve()
		script.onerror = () => {
			script.remove()
			reject(new Error(`[SpicyCardView] Could not load ${url}`))
		}
		document.head.appendChild(script)
	})
}

function loadPinyin(): Promise<PinyinFn> {
	pinyinLoad ??= (async () => {
		const existing = (window as any).pinyin?.pinyin
		if (typeof existing === "function") return existing as PinyinFn
		try {
			await loadScript(PINYIN_URL)
			const loaded = (window as any).pinyin?.pinyin
			if (typeof loaded === "function") return loaded as PinyinFn
			throw new Error("[SpicyCardView] pinyin did not register")
		} catch (error) {
			console.warn("[SpicyCardView] Pinyin from jsDelivr failed, using the fallback:", error)
			const url = PINYIN_FALLBACK_URL
			const pkg = await import(url) as any
			return pkg.pinyin as PinyinFn
		}
	})()
	// A failed load is tried again on the next Chinese song.
	pinyinLoad.catch(() => { pinyinLoad = null })
	return pinyinLoad
}

async function romanize(text: string, language: "Japanese" | "Korean" | "Chinese"): Promise<string> {
	if (!text.trim()) return text

	if (language === "Japanese") {
		const converter = await getRomajiConverter()
		return converter.convert(text, { to: "romaji", mode: "spaced" })
	}

	if (language === "Korean") {
		return romanizeKorean(text)
	}

	if (language === "Chinese") {
		const pinyin = await loadPinyin()
		const result = pinyin(text, { segment: false, group: true })
		return Array.isArray(result) ? result.join("-") : result
	}

	return text
}

export async function processRomanization(response: any): Promise<void> {
	const language = detectCJKLanguage(response)
	if (!language) return

	const promises: Promise<void>[] = []

	for (const group of response.Content ?? []) {
		if (group.Type !== "Vocal") continue

		for (const s of group.Lead?.Syllables ?? []) {
			promises.push(romanize(s.Text, language).then(r => { s.RomanizedText = r }))
		}

		for (const bg of group.Background ?? []) {
			for (const s of bg.Syllables ?? []) {
				promises.push(romanize(s.Text, language).then(r => { s.RomanizedText = r }))
			}
		}

		if (group.Text !== undefined) {
			promises.push(romanize(group.Text, language).then(r => { group.RomanizedText = r }))
		}
	}

	for (const line of response.Lines ?? []) {
		if (line.Text !== undefined) {
			promises.push(romanize(line.Text, language).then(r => { line.RomanizedText = r }))
		}
	}

	await Promise.all(promises)
}

export function prewarmKuroshiro(): void {
	getRomajiConverter().catch(() => {})
}
