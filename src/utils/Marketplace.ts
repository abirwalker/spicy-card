// Marketplace keys each install by the manifest's file path. Every release up to 1.2.4 had its own
// path, and those paths now hold the same loader as the current one, so every install runs the
// current release. One install is enough; extra ones only load a second loader.
// Ported from Liquid Lyrics (src/storage/marketplace.ts). Reads and writes local storage only.
import { compareVersions } from "./Instance"

const INSTALL_PREFIX = "marketplace:installed:abirwalker/spicy-card/"
const LOADER_INSTALL = `${INSTALL_PREFIX}Extension/Build/loader.js`
const INSTALLED_LIST = "marketplace:installed-extensions"
const DATABASE = "spicetify-marketplace"
const STORE = "settings"
const CLEAN_KEY = "SpicyCard/clean-version"

const installedVersion = (key: string) => key.match(/\/v(\d+(?:\.\d+)+)\//)?.[1] ?? null

// Keeps the loader's install when there is one, as that is what Marketplace offers today; otherwise
// the newest release path. Keys without a version are never removed, since they are not old releases.
function findExtraInstalls(read: (key: string) => string | undefined) {
	let list: unknown
	try {
		list = JSON.parse(read(INSTALLED_LIST) ?? "[]")
	} catch {
		return null
	}
	if (!Array.isArray(list)) return null
	const releases = list.filter((key): key is string =>
		typeof key === "string" && key.startsWith(INSTALL_PREFIX) && installedVersion(key) !== null)
	const kept = list.includes(LOADER_INSTALL) ? null : releases.reduce<string | null>((newest, key) =>
		newest && compareVersions(installedVersion(newest)!, installedVersion(key)!) >= 0 ? newest : key, null)
	const extra = releases.filter(key => key !== kept)
	return extra.length ? { remaining: list.filter(key => !extra.includes(key)), extra } : null
}

function pruneLocalStorage(): number {
	const found = findExtraInstalls(key => localStorage.getItem(key) ?? undefined)
	if (!found) return 0
	localStorage.setItem(INSTALLED_LIST, JSON.stringify(found.remaining))
	for (const key of found.extra) localStorage.removeItem(key)
	return found.extra.length
}

const settle = (request: IDBRequest | IDBTransaction) => new Promise<void>((resolve, reject) => {
	if (request instanceof IDBTransaction) {
		request.oncomplete = () => resolve()
		request.onabort = request.onerror = () => reject(request.error)
	} else {
		request.onsuccess = () => resolve()
		request.onerror = () => reject(request.error)
	}
})

// Newer Marketplace versions moved their settings from localStorage into IndexedDB.
async function pruneIndexedDB(): Promise<number> {
	// Opening a database that does not exist would create an empty one under Marketplace's name.
	if (typeof indexedDB?.databases !== "function") return 0
	if (!(await indexedDB.databases()).some(database => database.name === DATABASE)) return 0
	const opening = indexedDB.open(DATABASE)
	await settle(opening)
	const db = opening.result
	try {
		if (!db.objectStoreNames.contains(STORE)) return 0
		const reading = db.transaction(STORE).objectStore(STORE).getAll()
		await settle(reading)
		const records = new Map<string, string>()
		for (const record of reading.result as Array<{ key: string; value: string }>) records.set(record.key, record.value)
		const found = findExtraInstalls(key => records.get(key))
		if (!found) return 0
		const writing = db.transaction(STORE, "readwrite")
		const store = writing.objectStore(STORE)
		store.put({ key: INSTALLED_LIST, value: JSON.stringify(found.remaining) })
		for (const key of found.extra) store.delete(key)
		await settle(writing)
		return found.extra.length
	} finally {
		db.close()
	}
}

// Takes effect from the next start: Marketplace has already loaded this session's scripts.
export async function removeExtraInstalls(): Promise<number> {
	let removed = 0
	try {
		removed += pruneLocalStorage()
	} catch (error) {
		console.warn("[SpicyCardView] Could not clean extra installs from localStorage:", error)
	}
	try {
		removed += await pruneIndexedDB()
	} catch (error) {
		console.warn("[SpicyCardView] Could not clean extra installs from Marketplace storage:", error)
	}
	return removed
}

export function isMarkedClean(version: string): boolean {
	try {
		return localStorage.getItem(CLEAN_KEY) === version
	} catch {
		return false
	}
}

// Marked clean only when a check finds nothing. Marketplace writes a removed entry back if another
// extension is installed in the same session, so a check that removed something runs again next start.
export async function checkInstalls(version: string): Promise<number> {
	const removed = await removeExtraInstalls()
	try {
		if (removed) localStorage.removeItem(CLEAN_KEY)
		else localStorage.setItem(CLEAN_KEY, version)
	} catch {
		// Without storage the check simply runs again next start.
	}
	return removed
}
