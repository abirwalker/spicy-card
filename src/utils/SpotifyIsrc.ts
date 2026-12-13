// Looks up a track's ISRC from Spotify's own track metadata, so lyrics can be matched by recording
// instead of by title. Ported from Liquid Lyrics (src/player/isrc.ts).

const BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
const SPOTIFY_ID = /^[0-9A-Za-z]{22}$/
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/
const ISRC_TIMEOUT_MS = 1500
const MAX_CACHED_ISRCS = 100

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null

export function normalizeIsrc(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined
	const cleaned = value.replace(/-/g, "").trim().toUpperCase()
	return ISRC.test(cleaned) ? cleaned : undefined
}

export function spotifyIdToGid(id: string): string | null {
	if (!SPOTIFY_ID.test(id)) return null
	let value = BigInt(0)
	const base = BigInt(62)
	for (const ch of id) {
		value = value * base + BigInt(BASE62.indexOf(ch))
	}
	const hex = value.toString(16)
	// Real Spotify GIDs are 16 bytes; reject synthetic base62 values that overflow 128 bits.
	return hex.length <= 32 ? hex.padStart(32, "0") : null
}

export function parseSpotifyIsrc(body: unknown): string | undefined {
	if (!isRecord(body) || !Array.isArray(body.external_id)) return undefined
	for (const entry of body.external_id) {
		if (!isRecord(entry)) continue
		if (typeof entry.type === "string" && entry.type.toLowerCase() === "isrc") {
			const isrc = normalizeIsrc(entry.id)
			if (isrc) return isrc
		}
	}
	return undefined
}

export type IsrcResolver = (id: string | undefined) => string | undefined | Promise<string | undefined>

export function createSpotifyIsrcLookup(
	getApi: () => any = () => (globalThis as any).Spicetify?.Platform?.RequestBuilder
): IsrcResolver {
	const cache = new Map<string, string>()
	const pending = new Map<string, Promise<string | undefined>>()

	return (id: string | undefined) => {
		if (!id) return undefined
		const cached = cache.get(id)
		if (cached) return cached
		const gid = spotifyIdToGid(id)
		if (!gid) return undefined
		const api = getApi()
		const builder = typeof api?.getInstance === "function" ? api.getInstance() : api
		const buildRequest = typeof builder?.build === "function" ? () => builder.build() : null
		if (!buildRequest) return undefined

		// A song change and a re-render can ask for the same track at once; both share one request.
		const inFlight = pending.get(id)
		if (inFlight) return inFlight

		const controller = new AbortController()
		let timer: ReturnType<typeof setTimeout> | undefined

		const request = Promise.resolve()
			.then(() => {
				const timedOut = new Promise<never>((_, reject) => {
					timer = setTimeout(() => {
						controller.abort()
						reject(new Error("ISRC request timed out"))
					}, ISRC_TIMEOUT_MS)
				})
				let built = buildRequest()
					.withHost("https://spclient.wg.spotify.com")
					.withPath(`/metadata/4/track/${gid}`)
				// Request JSON so spclient does not answer with raw protobuf bytes.
				if (typeof built.withHeaders === "function") {
					built = built.withHeaders([["Accept", "application/json"]])
				}
				if (typeof built.withEndpointIdentifier === "function") {
					built = built.withEndpointIdentifier("/metadata/4/track/{gid}")
				}
				if (typeof built.withAbortSignal === "function") {
					built = built.withAbortSignal(controller.signal)
				}
				return Promise.race([built.send(), timedOut])
			})
			.then((response: any) => {
				const isrc = parseSpotifyIsrc(response?.body)
				if (isrc) {
					if (cache.size >= MAX_CACHED_ISRCS) cache.delete(cache.keys().next().value!)
					cache.set(id, isrc)
				}
				return isrc
			})
			.catch(() => undefined)
			.finally(() => {
				clearTimeout(timer)
				pending.delete(id)
			})

		pending.set(id, request)
		return request
	}
}

export const lookupSpotifyIsrc = createSpotifyIsrcLookup()
