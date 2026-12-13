// LyricsPlus (word-synced lyrics), ported from Liquid Lyrics (src/lyrics/providers/lyricsplus.ts).
import type { TransformedLyrics } from '../../types/Lyrics'
import type { TrackQuery } from '../BiniLyrics'
import { cleanTitle, getPrimaryArtist, normalizeMatchText, scoreCandidate, stripArtistCredit } from './matching'
import { fetchWithTimeout, isAborted, LookupContext } from './request'
import { buildLyrics, TimedLine, TimedSyllable } from './timed'

const API = "https://lyricsplus.binimum.org/v2/lyrics/get"
const TIMEOUT_MS = 12000

const isRecord = (value: unknown): value is Record<string, any> =>
	value !== null && typeof value === "object" && !Array.isArray(value)

function milliseconds(value: unknown): number | null {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function durationMs(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value * 1000)
	if (typeof value !== "string" || !/^\d+(?::[0-5]?\d){1,2}(?:\.\d+)?$/.test(value)) return undefined
	return Math.round(value.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) * 1000)
}

function lineFromBody(value: unknown): TimedLine | null {
	if (!isRecord(value) || typeof value.text !== "string" || !value.text.trim()) return null
	const text: string = value.text
	const startMs = milliseconds(value.time)
	const length = milliseconds(value.duration)
	const endMs = startMs !== null && length !== null ? startMs + length : null
	const rawSyllables = Array.isArray(value.syllabus) ? value.syllabus.filter(isRecord) : []
	const syllables = rawSyllables.map(syllable => {
		const start = milliseconds(syllable.time)
		const span = milliseconds(syllable.duration)
		return {
			text: typeof syllable.text === "string" ? syllable.text : "",
			start,
			end: start !== null && span !== null ? start + span : null
		}
	})
	const wordTimed = startMs !== null && syllables.length > 0 &&
		syllables.every(syllable => syllable.text && syllable.start !== null && syllable.end !== null) &&
		syllables.map(syllable => syllable.text).join("") === text
	return {
		text,
		start: startMs === null ? null : startMs / 1000,
		end: endMs === null ? null : endMs / 1000,
		...(wordTimed ? {
			syllables: syllables.map(s => ({ text: s.text, start: s.start! / 1000, end: s.end! / 1000 }) as TimedSyllable)
		} : {})
	}
}

function songwritersOf(value: unknown): string[] {
	if (!Array.isArray(value)) return []
	return [...new Set(value.filter((name): name is string => typeof name === "string")
		.map(name => name.replace(/\s+/g, " ").trim()).filter(Boolean))]
}

export function adaptLyricsPlus(body: unknown, query: TrackQuery): TransformedLyrics | null {
	if (!isRecord(body) || !Array.isArray(body.lyrics) || !isRecord(body.metadata)) return null
	const metadata = body.metadata
	const title = typeof metadata.title === "string" ? metadata.title : ""
	const artist = typeof metadata.artist === "string" ? metadata.artist : ""
	const album = typeof metadata.album === "string" ? metadata.album : ""
	if (scoreCandidate(query, {
		titles: [title], artists: [artist], albums: album ? [album] : [],
		durationMs: durationMs(metadata.totalDuration)
	}) === null) return null
	const lines = body.lyrics.map(lineFromBody).filter((line: TimedLine | null): line is TimedLine => line !== null)
	const songwriters = songwritersOf(metadata.songWriters)
	return buildLyrics(lines, {
		NaturalAlignment: "Left",
		Language: "und",
		...(songwriters.length ? { SongWriters: songwriters } : {})
	})
}

function matchesBroadResult(
	body: unknown, title: string, originalTitle: string, artists: string, expectedDurationMs: number | null
): boolean {
	if (!isRecord(body) || !isRecord(body.metadata)) return false
	const metadata = body.metadata
	const actualDurationMs = durationMs(metadata.totalDuration)
	const actualTitle = typeof metadata.title === "string" && typeof metadata.artist === "string"
		? normalizeMatchText(cleanTitle(stripArtistCredit(metadata.title, artists))) : ""
	return (actualTitle === normalizeMatchText(title) || actualTitle === normalizeMatchText(originalTitle)) &&
		typeof metadata.artist === "string" &&
		normalizeMatchText(getPrimaryArtist(metadata.artist)) === normalizeMatchText(getPrimaryArtist(artists)) &&
		(expectedDurationMs === null || (actualDurationMs !== undefined &&
			Math.abs(actualDurationMs - expectedDurationMs) <= 4000))
}

function alternateApostropheTitle(title: string): string | null {
	if (/[’‘]/.test(title)) return title.replace(/[’‘]/g, "'")
	if (title.includes("'")) return title.replace(/'/g, "’")
	return null
}

function lookupTitle(song: string, album: string | undefined, artist: string): string {
	const title = cleanTitle(stripArtistCredit(song.trim(), artist))
	const parts = /^(.*)\s+[-–—]\s+(.+)$/.exec(title) ??
		/^(.*)\s+\(([^()]+)\)$/.exec(title) ?? /^(.*)\s+\[([^\[\]]+)\]$/.exec(title)
	if (!parts || !parts[1].trim()) return title
	const suffix = normalizeMatchText(parts[2])
	const normalizedAlbum = normalizeMatchText(album)
	if (!suffix || /\b(?:version|mix|edit|remix|stripped|acoustic|live|instrumental|karaoke|sped up|slowed|rework|vip|demo)\b/.test(suffix)) return title
	const releaseTitle = album?.replace(/\s+(?:[-–—]\s*(?:single|ep)|\((?:single|ep)\))\s*$/i, "")
	const singleTitleMatches = releaseTitle !== album &&
		normalizeMatchText(releaseTitle) === normalizeMatchText(parts[1])
	const albumHasSoundtrack = /\b(?:soundtrack|original motion picture score)\b/.test(normalizedAlbum) &&
		` ${normalizedAlbum} `.includes(` ${suffix} `)
	return singleTitleMatches || albumHasSoundtrack || normalizedAlbum === suffix || normalizedAlbum.startsWith(`${suffix} `)
		? parts[1].trim() : title
}

export async function fetchLyricsPlus(query: TrackQuery, ctx?: LookupContext): Promise<TransformedLyrics | null> {
	const title = lookupTitle(query.title, query.album, query.artist)
	const artist = getPrimaryArtist(query.artist.trim())
	if (!title || !artist || isAborted(ctx)) return null
	const originalTitle = stripArtistCredit(query.title, query.artist)
	const expectedDurationMs = typeof query.durationMs === "number" &&
		Number.isFinite(query.durationMs) && query.durationMs > 0 ? query.durationMs : null

	const lookup = async (candidateTitle: string): Promise<TransformedLyrics | null> => {
		const params = new URLSearchParams({ title: candidateTitle, artist })
		const response = await fetchWithTimeout(`${API}?${params}`, TIMEOUT_MS, { provider: "lyricsplus", ctx })
		if (!response.ok) return null
		const body: unknown = await response.json()
		if (!matchesBroadResult(body, candidateTitle, originalTitle, query.artist, expectedDurationMs)) return null
		return adaptLyricsPlus(body, query)
	}

	try {
		const first = await lookup(title)
		if (first || isAborted(ctx)) return first
		// Apple titles in LyricsPlus mix ASCII and curly apostrophes, so retry once with the other form on a miss.
		const alternate = alternateApostropheTitle(title)
		return alternate ? await lookup(alternate) : null
	} catch {
		return null
	}
}
