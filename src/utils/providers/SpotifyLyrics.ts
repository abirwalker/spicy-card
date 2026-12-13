// Spotify's own lyrics (line-synced), ported from Liquid Lyrics (src/lyrics/providers/spotify.ts).
// Spicy card hides Spotify's lyrics card, so without this a song only Spotify has lyrics for showed none.
import type { TransformedLyrics } from '../../types/Lyrics'
import type { TrackQuery } from '../BiniLyrics'
import { isAborted, LookupContext } from './request'
import { buildLyrics, TimedLine } from './timed'

const TIMEOUT_MS = 10000

const isRecord = (value: unknown): value is Record<string, any> =>
	value !== null && typeof value === "object" && !Array.isArray(value)

const isInterludeText = (text: string): boolean => /^[♪♫♬♩]+$/u.test(text.trim())

export function adaptSpotifyLyrics(body: unknown, durationMs?: number): TransformedLyrics | null {
	if (!isRecord(body) || !isRecord(body.lyrics)) return null
	const lyrics = body.lyrics
	const rawLines = Array.isArray(lyrics.lines) ? lyrics.lines : null
	if (!rawLines || rawLines.length === 0) return null

	const syncType = typeof lyrics.syncType === "string" ? lyrics.syncType.toUpperCase() : "LINE_SYNCED"
	const isLineSynced = syncType === "LINE_SYNCED"
	if (!isLineSynced && syncType !== "UNSYNCED") return null

	const lines: { text: string; startMs: number | null; endMs: number | null }[] = []
	const boundaries: number[] = []
	const interludeStarts: number[] = []

	for (const rawLine of rawLines) {
		if (!isRecord(rawLine)) continue
		const text = typeof rawLine.words === "string" ? rawLine.words : ""
		if (!text.trim()) continue
		if (!isLineSynced) {
			lines.push({ text, startMs: null, endMs: null })
			continue
		}
		const rawStart = Number(rawLine.startTimeMs)
		if (!Number.isSafeInteger(rawStart) || rawStart < 0) continue
		boundaries.push(rawStart)
		if (isInterludeText(text)) {
			interludeStarts.push(rawStart)
			continue
		}
		const rawEnd = Number(rawLine.endTimeMs)
		lines.push({ text, startMs: rawStart, endMs: Number.isSafeInteger(rawEnd) && rawEnd > rawStart ? rawEnd : null })
	}
	if (lines.length === 0) return null

	if (isLineSynced) {
		lines.sort((a, b) => a.startMs! - b.startMs!)
		boundaries.sort((a, b) => a - b)
		interludeStarts.sort((a, b) => a - b)
		for (const line of lines) {
			if (line.endMs === null) {
				const next = boundaries.find(boundary => boundary > line.startMs!)
				line.endMs = next ??
					(typeof durationMs === "number" && Number.isSafeInteger(durationMs) && durationMs > line.startMs! ? durationMs : null)
			}
			const interludeStart = interludeStarts.find(start => start > line.startMs!)
			if (interludeStart !== undefined && (line.endMs === null || line.endMs > interludeStart)) line.endMs = interludeStart
		}
	}

	const timed: TimedLine[] = lines.map(line => ({
		text: line.text,
		start: line.startMs === null ? null : line.startMs / 1000,
		end: line.endMs === null ? null : line.endMs / 1000
	}))
	return buildLyrics(timed, {
		NaturalAlignment: lyrics.isRtlLanguage === true ? "Right" : "Left",
		Language: typeof lyrics.language === "string" && lyrics.language ? lyrics.language.toLowerCase() : "und"
	})
}

export async function fetchSpotifyLyrics(query: TrackQuery, ctx?: LookupContext): Promise<TransformedLyrics | null> {
	const spotifyId = query.spotifyId?.trim()
	const imageUri = query.imageUri?.trim()
	if (!spotifyId || !imageUri || isAborted(ctx)) return null

	const api = (globalThis as any).Spicetify?.Platform?.RequestBuilder
	const builder = typeof api?.getInstance === "function" ? api.getInstance() : api
	if (typeof builder?.build !== "function") return null

	const controller = new AbortController()
	const onAbort = () => controller.abort()
	ctx?.signal?.addEventListener("abort", onAbort, { once: true })
	let timer: ReturnType<typeof setTimeout> | undefined
	try {
		const stopped = new Promise<never>((_, reject) => {
			timer = setTimeout(() => {
				controller.abort()
				reject(new Error("Spotify lyrics timed out"))
			}, TIMEOUT_MS)
			controller.signal.addEventListener("abort", () => reject(new Error("Spotify lyrics aborted")), { once: true })
		})
		let request = builder.build()
			.withHost("https://spclient.wg.spotify.com/color-lyrics/v2")
			.withPath(`/track/${encodeURIComponent(spotifyId)}/image/${encodeURIComponent(imageUri)}`)
			.withQueryParameters({ format: "json", vocalRemoval: false })
		if (typeof request.withEndpointIdentifier === "function") request = request.withEndpointIdentifier("/track/{trackId}")
		if (typeof request.withAbortSignal === "function") request = request.withAbortSignal(controller.signal)
		const response = await Promise.race([request.send(), stopped])
		if (controller.signal.aborted) return null
		return adaptSpotifyLyrics(response?.body, query.durationMs)
	} catch {
		return null
	} finally {
		clearTimeout(timer)
		ctx?.signal?.removeEventListener("abort", onAbort)
	}
}
