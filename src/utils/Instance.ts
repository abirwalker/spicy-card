// Keeps one copy of Spicy Card running when several load (two Marketplace installs, or a Marketplace
// install beside a file copy). Ported from Liquid Lyrics (src/utils/instance.ts).
// Shared across bundles via Symbol.for, so copies built separately still see each other.

export type Origin = "dev" | "marketplace" | "manual" | "other"

export interface Copy {
	readonly version: string
	readonly origin: Origin
	readonly source: string | null
}

export interface Instance extends Copy {
	dispose(): void
	noticeCopy(copy: Copy): void
}

const KEY = Symbol.for("spicy-card.instance")
const registry = globalThis as typeof globalThis & { [KEY]?: Instance }

// Old release folders have names like v1.0.1.1.111, so versions can have any number of parts.
export function compareVersions(a: string, b: string): number {
	const parse = (version: string) => version.split("-")[0].split(".").map(Number)
	const [left, right] = [parse(a), parse(b)]
	for (let i = 0; i < Math.max(left.length, right.length); i++) {
		const difference = (left[i] || 0) - (right[i] || 0)
		if (difference) return difference
	}
	return 0
}

// The stack names the file this code was loaded from; document.currentScript is already null
// after the async startup. File names can contain brackets, as in a second download "spicy-card (1).js".
export function ownSource(): string | null {
	const url = new Error().stack?.match(/(https?:\/\/\S+?):\d+:\d+(?:\)|$)/m)?.[1]
	return url ? url.split(/[?#]/)[0] : null
}

// Spicetify serves extensions installed from a file under /extensions/, whatever they were renamed to.
export function manualFileName(source: string | null): string | null {
	if (!source) return null
	try {
		const file = new URL(source).pathname.match(/\/extensions\/([^/]+\.m?js)$/i)?.[1]
		return file ? decodeURIComponent(file) : null
	} catch {
		return null
	}
}

export function originOf(source: string | null, dev: boolean): Origin {
	if (dev) return "dev"
	if (manualFileName(source)) return "manual"
	try {
		if (/jsdelivr|githubusercontent/.test(new URL(source ?? "").hostname)) return "marketplace"
	} catch {
		// An unparseable source falls through to 'other'.
	}
	return "other"
}

// A dev build wins so the dev server can run beside an installed copy. On a version tie the
// Marketplace copy wins, since it is the one that receives updates.
function outranks(candidate: Copy, current: Copy): boolean {
	if ((candidate.origin === "dev") !== (current.origin === "dev")) return candidate.origin === "dev"
	const byVersion = compareVersions(candidate.version, current.version)
	if (byVersion) return byVersion > 0
	return candidate.origin === "marketplace" && current.origin !== "marketplace"
}

const describe = ({ version, origin, source }: Copy): Copy => ({ version, origin, source })

// Returns false when a copy that outranks this one is already running; this copy should then stop.
export function claimInstance(instance: Instance): boolean {
	const current = registry[KEY]
	if (current && current !== instance && !outranks(instance, current)) {
		current.noticeCopy(describe(instance))
		return false
	}
	// Registered before the old copy shuts down, so its release sees a successor.
	registry[KEY] = instance
	if (current && current !== instance) {
		try {
			current.dispose()
		} catch (error) {
			console.warn("[SpicyCardView] Older copy did not shut down cleanly:", error)
		}
		instance.noticeCopy(describe(current))
	}
	return true
}

export function releaseInstance(instance: Instance): void {
	if (registry[KEY] === instance) delete registry[KEY]
}
