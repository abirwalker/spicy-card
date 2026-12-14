// Asks the lyrics providers in tiers, as Liquid Lyrics does (src/lyrics/chain.ts):
// 1. Word-synced sources first: BiniLyrics, then LyricsPlus (AMLL too for titles in Chinese script).
//    Word-synced lyrics stop the search; line-synced lyrics found here end it after this tier.
// 2. Otherwise Spotify's own lyrics, AMLL and LRCLIB; line-synced lyrics stop the search.
// 3. Still nothing synced: AMLL and LRCLIB again with the remaster, soundtrack and feature credits
//    taken out of the title.
// When LRCLIB's exact match says the recording is instrumental and nothing synced was found, the song
// counts as instrumental. Sources the listener skipped with "Try another source" are left out.
import type { TransformedLyrics } from '../types/Lyrics'
import { fetchAmllLyrics, fetchBiniSource, fetchLrclibLyrics, TrackQuery } from './BiniLyrics'
import { fetchLyricsPlus } from './providers/LyricsPlus'
import { createCleanQuery } from './providers/matching'
import { isAborted, LookupContext } from './providers/request'
import { fetchSpotifyLyrics } from './providers/SpotifyLyrics'

type Provider = {
	id: string
	fetch: (query: TrackQuery, ctx: LookupContext) => Promise<TransformedLyrics | null>
}

const BINILYRICS: Provider = { id: "binilyrics", fetch: fetchBiniSource }
const LYRICSPLUS: Provider = { id: "lyricsplus", fetch: fetchLyricsPlus }
const AMLL: Provider = { id: "amll", fetch: fetchAmllLyrics }
const SPOTIFY: Provider = { id: "spotify", fetch: fetchSpotifyLyrics }
const LRCLIB: Provider = { id: "lrclib", fetch: fetchLrclibLyrics }

const HAN = /\p{Script=Han}/u

export function lyricsQuality(lyrics: TransformedLyrics | null): number {
	if (!lyrics) return -1
	if (lyrics.Type === "Syllable") return 3
	if (lyrics.Type === "Line") return 2
	return 1
}

async function runTier(
	query: TrackQuery,
	providers: Provider[],
	ctx: LookupContext,
	stopOnLine: boolean
): Promise<TransformedLyrics | null> {
	let best: TransformedLyrics | null = null
	for (const provider of providers) {
		if (isAborted(ctx)) return null
		let result: TransformedLyrics | null = null
		try {
			result = await provider.fetch(query, ctx)
		} catch (error) {
			console.warn(`[SpicyCardView] ${provider.id} request failed:`, error)
			continue
		}
		if (isAborted(ctx)) return null
		if (result) result.Source = provider.id
		const quality = lyricsQuality(result)
		if (quality === 3 || (stopOnLine && quality === 2)) return result
		if (quality > lyricsQuality(best)) best = result
	}
	return best
}

export type ChainResult = {
	lyrics: TransformedLyrics | null
	// True when no lyrics were found and LRCLIB's exact match marks the recording as instrumental.
	instrumental: boolean
	// False when a provider that was down could have found better lyrics, so the result is not kept.
	cacheable: boolean
}

export const SOURCE_NAMES: Record<string, string> = {
	binilyrics: "BiniLyrics",
	lyricsplus: "LyricsPlus",
	amll: "AMLL",
	spotify: "Spotify",
	lrclib: "LRCLIB",
}

export async function findLyrics(
	query: TrackQuery,
	ctx: LookupContext,
	skipped: ReadonlySet<string> = new Set()
): Promise<ChainResult> {
	const hasSearch = Boolean(query.title.trim() || query.artist.trim() || query.isrc)
	if (!hasSearch) return { lyrics: null, instrumental: false, cacheable: true }

	const allowed = (provider: Provider) => !skipped.has(provider.id)
	const amllFirst = HAN.test(`${query.title} ${query.artist}`)
	const primary = [BINILYRICS, LYRICSPLUS, ...(amllFirst ? [AMLL] : [])].filter(allowed)
	const fallback = [SPOTIFY, ...(amllFirst ? [] : [AMLL]), LRCLIB].filter(allowed)

	let result = await runTier(query, primary, ctx, false)
	if (!isAborted(ctx) && lyricsQuality(result) < 2) {
		const fallbackResult = await runTier(query, fallback, ctx, true)
		if (lyricsQuality(fallbackResult) > lyricsQuality(result)) result = fallbackResult
	}

	// LRCLIB matched this exact recording and says it has no vocals; a looser search would only find
	// other versions of the song.
	const instrumental = ctx.instrumental === true && lyricsQuality(result) < 2

	const cleanQuery = createCleanQuery(query)
	if (!isAborted(ctx) && !instrumental && lyricsQuality(result) < 2 && cleanQuery) {
		const cleanResult = await runTier(cleanQuery, fallback.filter(provider => provider !== SPOTIFY), ctx, true)
		if (lyricsQuality(cleanResult) > lyricsQuality(result)) result = cleanResult
	}

	// Only the first tier gives word timing in practice; the fallback tier gives line timing at best.
	const wordProviders = new Set(primary.map(provider => provider.id))
	const couldImprove = [...ctx.unreachable].some(id => lyricsQuality(result) < (wordProviders.has(id) ? 3 : 2))
	return {
		lyrics: instrumental ? null : result,
		instrumental,
		cacheable: !couldImprove
	}
}
