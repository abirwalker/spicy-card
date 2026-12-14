// Two-tier lyrics cache: an in-memory Map in front of an IndexedDB store, as Liquid Lyrics keeps its cache
// (src/storage/cache.ts). IndexedDB has room for far more than localStorage, which a full cache once
// filled until Spotify went blank (issue #2). Without IndexedDB the memory tier still works on its own.

const DB_NAME = "spicy-card-cache"
const DB_VERSION = 1
const STORE = "lyrics"
const LEGACY_PREFIX = "SpicyCard/lyrics/"

const TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days for synced lyrics and instrumental songs
// "No lyrics" and unsynced lyrics are asked for again sooner, since providers keep adding songs.
const NEGATIVE_TTL_MS = 60 * 60 * 1000 // 1 hour
const STATIC_TTL_MS = 24 * 60 * 60 * 1000 // 1 day
const MAX_STORED_ENTRIES = 300
const MAX_MEMORY_ENTRIES = 100
// The current track's lyrics load at startup, so the first cleanup waits until that is done.
const PRUNE_DELAY_MS = 30_000

type CacheEntry = {
	trackId: string
	data: any
	fetchedAt: number
}

function ttlFor(data: any): number {
	if (data === null) return NEGATIVE_TTL_MS
	if (data?.Type === "Static") return STATIC_TTL_MS
	return TTL_MS
}

function isExpired(entry: CacheEntry | null | undefined, now: number): boolean {
	return !entry || typeof entry.fetchedAt !== "number" || isNaN(entry.fetchedAt) || now - entry.fetchedAt > ttlFor(entry.data)
}

// --- Tier 1: memory ---
const memoryCache = new Map<string, CacheEntry>()

function rememberInMemory(entry: CacheEntry): void {
	memoryCache.delete(entry.trackId)
	memoryCache.set(entry.trackId, entry)
	while (memoryCache.size > MAX_MEMORY_ENTRIES) {
		const oldestKey = memoryCache.keys().next().value
		if (oldestKey === undefined) break
		memoryCache.delete(oldestKey)
	}
}

// --- Tier 2: IndexedDB ---
let dbPromise: Promise<IDBDatabase | null> | null = null

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

// Lyrics saved by 1.2.6 and earlier lived in localStorage. They carry no source, which "Try another
// source" needs, so they are dropped rather than moved; each song is looked up once more.
function removeLegacyEntries(): void {
	try {
		const legacy: string[] = []
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i)
			if (key?.startsWith(LEGACY_PREFIX)) legacy.push(key)
		}
		for (const key of legacy) localStorage.removeItem(key)
	} catch (error) {
		console.warn("[SpicyCardView] Could not remove old lyrics cache entries:", error)
	}
}

function openDb(): Promise<IDBDatabase | null> {
	if (dbPromise) return dbPromise
	dbPromise = new Promise<IDBDatabase | null>((resolve) => {
		removeLegacyEntries()
		let request: IDBOpenDBRequest
		try {
			request = indexedDB.open(DB_NAME, DB_VERSION)
		} catch (error) {
			console.warn("[SpicyCardView] IndexedDB unavailable, lyrics are cached in memory only:", error)
			resolve(null)
			return
		}
		request.onupgradeneeded = () => {
			const db = request.result
			if (!db.objectStoreNames.contains(STORE)) {
				const store = db.createObjectStore(STORE, { keyPath: "trackId" })
				store.createIndex("fetchedAt", "fetchedAt")
			}
		}
		request.onsuccess = () => {
			const db = request.result
			// Another copy of the extension upgrading the database closes this connection cleanly.
			db.onversionchange = () => {
				db.close()
				dbPromise = null
			}
			resolve(db)
		}
		request.onerror = () => {
			console.warn("[SpicyCardView] Could not open the lyrics cache:", request.error)
			resolve(null)
		}
		request.onblocked = () => resolve(null)
	})
	return dbPromise
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>): Promise<T | undefined> {
	const db = await openDb()
	if (!db) return undefined
	try {
		const transaction = db.transaction(STORE, mode)
		const done = new Promise<void>((resolve, reject) => {
			transaction.oncomplete = () => resolve()
			transaction.onerror = () => reject(transaction.error)
			transaction.onabort = () => reject(transaction.error)
		})
		const result = await run(transaction.objectStore(STORE))
		await done
		return result
	} catch (error) {
		console.warn("[SpicyCardView] Lyrics cache error:", error)
		return undefined
	}
}

let pruneTimer: ReturnType<typeof setTimeout> | undefined

function schedulePrune(delayMs: number): void {
	clearTimeout(pruneTimer)
	pruneTimer = setTimeout(() => void pruneStore(), delayMs)
}

// Removes expired entries, then the oldest ones past the limit.
async function pruneStore(): Promise<void> {
	const now = Date.now()
	await withStore("readwrite", async (store) => {
		const entries = await requestToPromise(store.getAll() as IDBRequest<CacheEntry[]>)
		const valid: CacheEntry[] = []
		for (const entry of entries) {
			if (isExpired(entry, now)) store.delete(entry.trackId)
			else valid.push(entry)
		}
		if (valid.length > MAX_STORED_ENTRIES) {
			valid.sort((a, b) => a.fetchedAt - b.fetchedAt)
			for (const entry of valid.slice(0, valid.length - MAX_STORED_ENTRIES)) store.delete(entry.trackId)
		}
	})
}

let unsavedSince = 0

function storeEntry(entry: CacheEntry): void {
	void withStore("readwrite", async (store) => {
		store.put(entry)
	}).then(() => {
		// Pruning reads every entry, so it runs after a batch of new songs rather than after each one.
		if (++unsavedSince >= 20) {
			unsavedSince = 0
			schedulePrune(5_000)
		}
	})
}

// --- Public API ---

// Returns the cached lyrics, null for a song cached as having none, or undefined when nothing is cached.
export async function getLyricsFromCache(trackId: string): Promise<any | undefined> {
	const now = Date.now()
	const memory = memoryCache.get(trackId)
	if (memory) {
		if (!isExpired(memory, now)) {
			rememberInMemory(memory)
			return memory.data
		}
		memoryCache.delete(trackId)
	}

	const stored = await withStore("readonly", (store) =>
		requestToPromise(store.get(trackId) as IDBRequest<CacheEntry | undefined>)
	)
	if (!stored) return undefined
	if (isExpired(stored, Date.now())) {
		void withStore("readwrite", async (store) => { store.delete(trackId) })
		return undefined
	}
	rememberInMemory(stored)
	return stored.data
}

export function setLyricsCache(trackId: string, data: any): void {
	const entry: CacheEntry = { trackId, data, fetchedAt: Date.now() }
	rememberInMemory(entry)
	storeEntry(entry)
}

export function setLyricsCacheNegative(trackId: string): void {
	setLyricsCache(trackId, null)
}

export function removeLyricsFromCache(trackId: string): void {
	memoryCache.delete(trackId)
	void withStore("readwrite", async (store) => { store.delete(trackId) })
}

// Opens the store, drops the old localStorage entries and prunes once the current track has loaded.
export function cleanupLyricsCache(): void {
	void openDb()
	schedulePrune(PRUNE_DELAY_MS)
}

export async function clearLyricsCache(): Promise<void> {
	memoryCache.clear()
	removeLegacyEntries()
	await withStore("readwrite", async (store) => { store.clear() })
}
