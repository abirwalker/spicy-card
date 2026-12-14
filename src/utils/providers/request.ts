// Shared request plumbing for the lyrics providers. Ported from Liquid Lyrics (src/lyrics/providers/request.ts).

// "Could not reach the server" is kept apart from "has no lyrics": a weaker result is not cached while
// a provider was down, and the card retries the track.
export class ProviderUnavailable extends Error {
	constructor(providers: string) {
		super(`${providers} unreachable`)
		this.name = "ProviderUnavailable"
	}
}

export type LookupContext = {
	// Aborted when the track changes, so the old lookup stops sending requests.
	signal?: AbortSignal
	// Providers that timed out, failed to connect, or answered 429 or 5xx during this lookup.
	unreachable: Set<string>
	// Set when a provider says the exact recording has no vocals (LRCLIB's instrumental flag).
	instrumental?: boolean
}

export const newLookupContext = (signal?: AbortSignal): LookupContext => ({ signal, unreachable: new Set() })

export const isAborted = (ctx?: LookupContext): boolean => ctx?.signal?.aborted === true

export async function fetchWithTimeout(
	url: string,
	timeoutMs: number,
	options: { headers?: Record<string, string>; provider?: string; ctx?: LookupContext } = {}
): Promise<Response> {
	const { headers, provider, ctx } = options
	const controller = new AbortController()
	const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
	const callerSignal = ctx?.signal
	const onAbort = () => controller.abort()
	if (callerSignal?.aborted) controller.abort()
	else callerSignal?.addEventListener("abort", onAbort, { once: true })
	try {
		const response = await fetch(url, { signal: controller.signal, headers })
		if (provider && ctx && (response.status === 429 || response.status >= 500)) ctx.unreachable.add(provider)
		return response
	} catch (error) {
		// A stop requested by the track change is not an outage.
		if (provider && ctx && !callerSignal?.aborted) ctx.unreachable.add(provider)
		throw error
	} finally {
		clearTimeout(timeoutId)
		callerSignal?.removeEventListener("abort", onAbort)
	}
}
