// Choices the listener makes for a single song, kept apart from the lyrics cache so they never expire
// and survive a cache clear. Both lists are small: one Spotify track id per marked or skipped song.
// The instrumental marks follow Liquid Lyrics (src/storage/instrumental-marks.ts).

const INSTRUMENTAL_KEY = "SpicyCard/instrumental-tracks"
const SKIPPED_SOURCES_KEY = "SpicyCard/skipped-sources"
// Oldest choices are dropped past these limits, so the lists can never fill the storage quota.
const MAX_INSTRUMENTAL_MARKS = 500
const MAX_SKIPPED_TRACKS = 300

function readJson(key: string): unknown {
	try {
		return JSON.parse(localStorage.getItem(key) ?? "null")
	} catch {
		return null
	}
}

function writeJson(key: string, value: unknown): void {
	try {
		localStorage.setItem(key, JSON.stringify(value))
	} catch (error) {
		console.warn("[SpicyCardView] Could not save a track choice:", error)
	}
}

function readMarks(): string[] {
	const stored = readJson(INSTRUMENTAL_KEY)
	return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []
}

export function isMarkedInstrumental(trackId: string | null | undefined): boolean {
	return !!trackId && readMarks().includes(trackId)
}

export function setMarkedInstrumental(trackId: string, marked: boolean): void {
	const marks = readMarks().filter(id => id !== trackId)
	if (marked) marks.push(trackId)
	writeJson(INSTRUMENTAL_KEY, marks.slice(-MAX_INSTRUMENTAL_MARKS))
}

// Track id -> providers the listener moved past, in the order they were skipped.
function readSkips(): [string, string[]][] {
	const stored = readJson(SKIPPED_SOURCES_KEY)
	if (!Array.isArray(stored)) return []
	return stored.filter((entry): entry is [string, string[]] =>
		Array.isArray(entry) && typeof entry[0] === "string" && Array.isArray(entry[1]) &&
		entry[1].every((source: unknown) => typeof source === "string")
	)
}

export function getSkippedSources(trackId: string): Set<string> {
	return new Set(readSkips().find(([id]) => id === trackId)?.[1] ?? [])
}

export function setSkippedSources(trackId: string, sources: Iterable<string>): void {
	const list = [...new Set(sources)]
	const entries = readSkips().filter(([id]) => id !== trackId)
	if (list.length > 0) entries.push([trackId, list])
	writeJson(SKIPPED_SOURCES_KEY, entries.slice(-MAX_SKIPPED_TRACKS))
}
