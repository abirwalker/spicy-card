import { TransformedLyrics } from '../types/Lyrics'
import { TrackQuery } from './BiniLyrics'
import { findLyrics } from './LyricsChain'
import { newLookupContext, ProviderUnavailable } from './providers/request'
import { processRomanization, detectCJKLanguage } from './processLyrics'
import { getLyricsFromCache, setLyricsCache, setLyricsCacheNegative } from './LyricsCache'
import { getSkippedSources, isMarkedInstrumental } from './TrackMarks'
import { populateSpotifyCredits } from './SpotifyCredits'
import { lookupSpotifyIsrc } from './SpotifyIsrc'

export type LyricsResult = {
	lyrics: TransformedLyrics
	// Resolves when background romanization is complete (or failed).
	// CardView awaits this before re-rendering when the user clicks romanize.
	romanizationReady: Promise<void>
	creditsReady: Promise<void>
}

// A song with no vocals: marked by the listener, or reported by LRCLIB's exact match.
export type InstrumentalResult = {
	instrumental: true
	markedByUser: boolean
}

export const isInstrumentalResult = (value: unknown): value is InstrumentalResult =>
	typeof value === "object" && value !== null && (value as InstrumentalResult).instrumental === true

// What the cache holds for a song LRCLIB reports as instrumental.
const INSTRUMENTAL_CACHE_VALUE = { Instrumental: true }

function startRomanization(lyrics: TransformedLyrics): Promise<void> {
	const cjkLanguage = detectCJKLanguage(lyrics)
	if (cjkLanguage && !lyrics.RomanizedLanguage) lyrics.RomanizedLanguage = cjkLanguage
	// Runs in the background; RomanizedText fields are filled in place, and CardView waits on this
	// promise before switching to romanized text.
	return cjkLanguage
		? processRomanization(lyrics).catch((err) =>
			console.warn("[SpicyCardView] Background romanization failed:", err)
		  )
		: Promise.resolve()
}

function cleanIsrc(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined
	const cleaned = value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase()
	return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(cleaned) ? cleaned : undefined
}

function findIsrc(value: unknown, depth = 0): string | undefined {
	if (!value || depth > 8 || typeof value !== "object") return undefined
	for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
		if (/isrc/i.test(key)) {
			const valid = cleanIsrc(child)
			if (valid) return valid
		}
		if (typeof child === "object" && child !== null) {
			const record = child as Record<string, unknown>
			if (record.type === "isrc" || /isrc/i.test(String(record.type ?? ""))) {
				const fromId = cleanIsrc(record.id) || cleanIsrc(record.value)
				if (fromId) return fromId
			}
			const nested = findIsrc(child, depth + 1)
			if (nested) return nested
		}
	}
	return undefined
}

async function getTrackIsrc(trackId: string, item: any, meta: any): Promise<string | undefined> {
	const direct = cleanIsrc(meta?.isrc) || cleanIsrc(meta?.isrc_id) || cleanIsrc(meta?.track_isrc) ||
		cleanIsrc(item?.isrc) || cleanIsrc(item?.external_ids?.isrc)
	if (direct) return direct

	if (Array.isArray(item?.external_id)) {
		for (const entry of item.external_id) {
			const isrc = cleanIsrc(entry?.id || entry?.value)
			if (isrc) return isrc
		}
	}

	const embedded = findIsrc(meta) ?? findIsrc(item)
	if (embedded) return embedded

	// Player data rarely carries the ISRC, so ask Spotify's track metadata (spclient metadata/4) for it,
	// as Liquid Lyrics does. It replaces the old sp://metadata Cosmos call at the same cost: one request
	// with a 1.5 second limit, now cached per track. Title and artist lookup still runs without it.
	try {
		return await lookupSpotifyIsrc(trackId)
	} catch {
		return undefined
	}
}

export type FetchOptions = {
	// Ask the providers again even when the cache has an answer ("Try another source").
	skipCache?: boolean
}

// Returns null when the track has no lyrics or the lookup was stopped by a track change. Throws
// ProviderUnavailable when nothing was found while a provider was down, so the card can retry.
export async function fetchAndAdaptLyrics(
	trackId: string,
	signal?: AbortSignal,
	options: FetchOptions = {}
): Promise<LyricsResult | InstrumentalResult | null> {
	if (isMarkedInstrumental(trackId)) return { instrumental: true, markedByUser: true }

	if (!options.skipCache) {
		const cached = await getLyricsFromCache(trackId)
		if (signal?.aborted) return null
		if (cached === null) return null
		if (cached?.Instrumental === true) return { instrumental: true, markedByUser: false }
		if (cached !== undefined) {
			const romanizationReady = startRomanization(cached)
			return { lyrics: cached, romanizationReady, creditsReady: populateSpotifyCredits(trackId, cached) }
		}
	}

	try {
		const item = Spicetify.Player.data?.item
		const meta = (item as any)?.metadata
		const songTitle = meta?.title || item?.name || ""

		let artistName = meta?.artist_name || ""
		if (!artistName && Array.isArray(item?.artists)) {
			artistName = item.artists.map((a: any) => a?.name).filter(Boolean).join(", ")
		} else if (!artistName && item?.artists?.[0]?.name) {
			artistName = item.artists[0].name
		}

		if (!songTitle && !artistName) {
			return null
		}

		const isrc = await getTrackIsrc(trackId, item, meta)
		if (signal?.aborted) return null
		const skipped = getSkippedSources(trackId)
		console.info("[SpicyCardView] Lyrics lookup", {
			trackId,
			title: songTitle,
			artist: artistName,
			isrc: isrc ?? "unavailable",
			...(skipped.size > 0 ? { skipped: [...skipped] } : {})
		})

		const query: TrackQuery = {
			title: songTitle,
			artist: artistName,
			album: meta?.album_title || item?.album?.name,
			durationMs: Number(meta?.duration || item?.duration || 0),
			isrc,
			spotifyId: trackId,
			imageUri: typeof meta?.image_url === "string" && meta.image_url.startsWith("spotify:image:") ? meta.image_url : undefined
		}

		const ctx = newLookupContext(signal)
		const { lyrics, instrumental, cacheable } = await findLyrics(query, ctx, skipped)
		// A stopped lookup may have skipped providers, so its result is neither kept nor shown.
		if (signal?.aborted) return null

		if (instrumental) {
			if (cacheable) setLyricsCache(trackId, INSTRUMENTAL_CACHE_VALUE)
			return { instrumental: true, markedByUser: false }
		}

		if (!lyrics) {
			if (ctx.unreachable.size > 0) throw new ProviderUnavailable([...ctx.unreachable].join(", "))
			// With sources skipped, "nothing left" says nothing about the song itself.
			if (skipped.size === 0) setLyricsCacheNegative(trackId)
			return null
		}

		// Cache the adapted lyrics, unless a provider that was down might have had better ones
		if (cacheable) setLyricsCache(trackId, lyrics)

		const romanizationReady = startRomanization(lyrics)
		return { lyrics, romanizationReady, creditsReady: populateSpotifyCredits(trackId, lyrics, cacheable) }
	} catch (error) {
		if (error instanceof ProviderUnavailable) throw error
		console.error("[SpicyCardView] fetchAndAdaptLyrics error:", error)
		return null
	}
}
