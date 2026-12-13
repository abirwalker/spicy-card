// Title and artist matching, ported from Liquid Lyrics (src/lyrics/providers/matching.ts and cleaner.ts).
import type { TrackQuery } from '../BiniLyrics'

const VERSION_MARKER = /\b(remix|stripped|acoustic|live|instrumental|karaoke|sped[ -]?up|slowed|rework|vip|demo|radio[ -]?edit)\b/gi
export const MAX_DURATION_DIFF_MS = 10000

export interface MatchCandidate {
	titles: string[]
	artists: string[]
	albums?: string[]
	durationMs?: number
}

export function normalizeMatchText(value: string | undefined): string {
	return (value ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
		.toLocaleLowerCase().replace(/&/g, " and ")
		.replace(/[^\p{L}\p{N}]+/gu, " ").trim()
}

export function artistNames(value: string): string[] {
	return value.split(/\s*(?:,|;|&|\bfeat\.?\b|\bft\.?\b|\bwith\b)\s*/gi)
		.map(part => normalizeMatchText(part)).filter(Boolean)
}

export function titleArtistCredits(title: string): string[] {
	return [...title.matchAll(/(?:[([]\s*(?:feat|ft|with)\.?|\b(?:feat|ft)\.?)\s+([^()[\]]+)/gi)]
		.flatMap(match => match[1].split(/\s*(?:,|;|&|\b(?:feat|ft|with)\.?)\s*/gi))
		.map(name => name.trim()).filter(Boolean)
}

export function stripArtistCredit(song: string, artist: string): string {
	const credit = /\s+(?:\(([^()]+)\)|\[([^\[\]]+)\])$/.exec(song)
	if (!credit || credit.index === 0) return song
	const artists = artistNames(artist)
	const credited = artistNames(credit[1] ?? credit[2])
	return credited.length > 0 && credited.every(name => artists.includes(name))
		? song.slice(0, credit.index).trim() : song
}

// Strip bracketed credits only for title text checks; artist and version checks still inspect raw titles.
export function stripTitleCredits(title: string, artist = ""): string {
	const withoutTrailing = artist ? stripArtistCredit(title, artist) : title
	return withoutTrailing
		.replace(/[(\[]\s*(?:feat\.?|ft\.?|with)\s+[^()[\]]+[)\]]/gi, "")
		.replace(/\s+/g, " ")
		.trim() || title
}

function containsArtist(title: string, artist: string): boolean {
	return ` ${normalizeMatchText(title)} `.includes(` ${artist} `)
}

function textMatches(left: string, right: string): boolean {
	const a = normalizeMatchText(left)
	const b = normalizeMatchText(right)
	if (!a || !b) return false
	if (a === b) return true
	return Math.min([...a].length, [...b].length) >= 4 && (a.includes(b) || b.includes(a))
}

function versions(value: string): Set<string> {
	return new Set([...value.matchAll(VERSION_MARKER)].map(match => normalizeMatchText(match[0])))
}

export function hasUnexpectedVersion(requestedTitle: string, candidateTitles: string[]): boolean {
	const requestedVersions = versions(requestedTitle)
	return candidateTitles.some(title => [...versions(title)].some(version => !requestedVersions.has(version)))
}

export function scoreCandidate(query: TrackQuery, candidate: MatchCandidate): number | null {
	if (hasUnexpectedVersion(query.title, candidate.titles)) return null

	const queryTitle = stripTitleCredits(query.title, query.artist)
	const candidateArtist = candidate.artists.join(", ")
	const candidateTitles = candidate.titles.map(title => stripTitleCredits(title, candidateArtist))
	const exactTitle = candidateTitles.some(title => normalizeMatchText(title) === normalizeMatchText(queryTitle))
	if (!candidateTitles.some(title => textMatches(title, queryTitle))) return null
	const wantedArtists = [...artistNames(query.artist), ...titleArtistCredits(query.title).flatMap(artistNames)]
	const returnedArtists = [...candidate.artists.flatMap(artistNames),
		...candidate.titles.flatMap(titleArtistCredits).flatMap(artistNames)]
	const artistMatch = wantedArtists.length > 0 && wantedArtists.every(wanted =>
		returnedArtists.includes(wanted) || candidate.titles.some(title => containsArtist(title, wanted))) &&
		returnedArtists.every(artist => wantedArtists.includes(artist) || containsArtist(query.title, artist))
	if (!artistMatch) return null

	let score = (exactTitle ? 120 : 55) + 80
	if (query.album && candidate.albums?.some(album => textMatches(album, query.album!))) score += 20
	if (query.durationMs && candidate.durationMs) {
		const difference = Math.abs(query.durationMs - candidate.durationMs)
		if (difference <= 2000) score += 80
		else if (difference <= 4000) score += 35
		else if (difference > MAX_DURATION_DIFF_MS) return null
	}
	return score
}

// --- Title cleaning (Liquid Lyrics src/lyrics/cleaner.ts) ---

function stripSoundtrackCredit(title: string): string {
	const credit = /\s+(?:[-–—]\s*from\s+(.+)|\(from\s+([^()]*)\)|\[from\s+([^\[\]]*)\])\s*$/i.exec(title)
	if (!credit || credit.index === 0) return title
	const source = credit[1] ?? credit[2] ?? credit[3]
	if (!/\p{L}/u.test(source) ||
		/\b(?:remix|stripped|acoustic|live|instrumental|karaoke|sped[ -]?up|slowed|rework|vip|demo|radio[ -]?edit)\b/i.test(source)) return title
	return title.slice(0, credit.index)
}

function stripFeaturedCredit(title: string): string {
	let depth = 0
	for (let index = 0; index < title.length; index++) {
		const character = title[index]
		if (character === "(" || character === "[") depth++
		else if (character === ")" || character === "]") depth = Math.max(0, depth - 1)
		else if (depth === 0 && /\s/.test(character) && /^\s+(?:feat|ft)\.?\s+/i.test(title.slice(index))) {
			return title.slice(0, index)
		}
	}
	return title
}

export function cleanTitle(title: string): string {
	if (!title) return ""
	return stripSoundtrackCredit(stripFeaturedCredit(title
		.replace(/[\(\[](?:feat|ft)\.?\s+[^\)\]]+[\)\]]/gi, "")
		.replace(/[\(\[]with\s+[^\)\]]+[\)\]]/gi, "")
		.replace(/[\(\[](?:remastered|remaster|bonus track|deluxe edition|anniversary edition)[^\)\]]*[\)\]]/gi, "")
		.replace(/\s*-\s*(?:remastered|remaster|\d{4}\s+remaster|single version|radio edit|original mix|bonus track).*/gi, "")
		.trim())).trim()
}

export function getPrimaryArtist(artist: string): string {
	if (!artist) return ""
	const first = artist.split(/[,;/]|\s+(?:feat|ft)\.?\s+/i)[0]
	return first ? first.trim() : artist.trim()
}

// A second query with the remaster, soundtrack and feature credits taken out of the title, or null when
// cleaning changes nothing. It drops the ISRC and Spotify ID: those lookups already ran with the first query.
export function createCleanQuery(query: TrackQuery): TrackQuery | null {
	const cleanedTitle = cleanTitle(query.title)
	if (!cleanedTitle || cleanedTitle.toLowerCase() === query.title.toLowerCase().trim()) return null

	return {
		...query,
		title: cleanedTitle,
		artist: [query.artist, ...titleArtistCredits(query.title).filter(artist =>
			!` ${normalizeMatchText(query.artist)} `.includes(` ${normalizeMatchText(artist)} `))].join(", "),
		isrc: undefined,
		spotifyId: undefined,
		imageUri: undefined
	}
}
