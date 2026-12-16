import { auth } from './firebase';
import {
  clearPersistedEntries,
  readPersistedEntry,
  writePersistedEntry,
} from './persistentCache';

const DEFAULT_TTL_MS = 3 * 60_000;
const MAX_CONCURRENT = 4;
const SYNC_FRESH_MS = 3 * 60_000;
const SYNC_FULL_REFRESH_MS = 12 * 60 * 60_000;
const SYNC_OVERLAP_MS = 10 * 60_000;
const SYNC_STORAGE_VERSION = 1;
const SYNC_STORAGE_PREFIX = 'synced:';

export const FIRESTORE_CACHE_KEYS = {
  clientes: 'clientes',
  estagiarios: 'estagiarios',
  entrevistas: 'entrevistas',
  /** Public vacancy list — never share key/data with admin getAll. */
  entrevistasPublic: 'entrevistas:public',
  mensalidades: 'mensalidades',
  grupos: 'grupos',
  entrevistaCandidatos: 'entrevistaCandidatos',
  clienteContratoLinks: 'clienteContratoLinks',
  vinculacoesAtivas: 'vinculacoes:ativas',
  relatorioHistoricoDatas: 'relatorio:historicoDatas',
  gruposPublic: 'grupos:public',
} as const;

export const VINCULACOES_CACHE_PREFIX = 'vinculacoes:';

type CacheEntry = {
  expiresAt: number;
  data: unknown;
  /** Auth uid that populated the entry; null = anonymous/public. */
  uid: string | null;
};

const cache = new Map<string, CacheEntry>();
type InflightEntry = {
  promise: Promise<unknown>;
  /** Auth uid that started this fetch; must match joiner. */
  uid: string | null;
};
const inflight = new Map<string, InflightEntry>();
/** Bumped on invalidate so in-flight fetches do not re-populate stale cache. */
const generations = new Map<string, number>();
/** Max retries when auth/generation flips mid-flight (avoid returning prior-owner data). */
const MAX_AUTH_RETRY = 2;

/** Current Firebase Auth uid for cache ownership (set from auth layer). */
let cacheOwnerUid: string | null = null;

let activeReads = 0;
const waitQueue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (activeReads < MAX_CONCURRENT) {
    activeReads += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeReads += 1;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeReads = Math.max(0, activeReads - 1);
  const next = waitQueue.shift();
  if (next) next();
}

async function withConcurrency<T>(fetcher: () => Promise<T>): Promise<T> {
  await acquireSlot();
  try {
    return await fetcher();
  } finally {
    releaseSlot();
  }
}

function bumpGeneration(key: string): void {
  generations.set(key, (generations.get(key) ?? 0) + 1);
}

function knownKeys(): Set<string> {
  const keys = new Set<string>(Object.values(FIRESTORE_CACHE_KEYS));
  for (const key of cache.keys()) keys.add(key);
  for (const key of syncedEntries.keys()) keys.add(key);
  for (const key of inflight.keys()) keys.add(key);
  for (const key of generations.keys()) keys.add(key);
  return keys;
}

function asSafeResult<T>(data: T): T {
  if (Array.isArray(data)) {
    return data.map((item) => asSafeResult(item)) as T;
  }
  if (data && typeof data === 'object') {
    const proto = Object.getPrototypeOf(data);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
        out[key] = asSafeResult(value);
      }
      return out as T;
    }
  }
  return data;
}

function isCacheOwnerMatch(entryUid: string | null): boolean {
  return entryUid === cacheOwnerUid;
}

/**
 * Bind cache ownership to the signed-in Firebase uid.
 * Clears all cached reads when the uid changes (login/logout/switch user).
 */
export function setFirestoreCacheAuthUid(uid: string | null): void {
  if (uid === cacheOwnerUid) return;
  const previousUid = cacheOwnerUid;
  cacheOwnerUid = uid;
  resetMemoryCaches();
  if (previousUid !== null) {
    void clearPersistedEntries();
  }
}

export function getFirestoreCacheAuthUid(): string | null {
  return cacheOwnerUid;
}

/**
 * Coalesce identical in-flight reads and optionally cache the result (TTL).
 * Use ttlMs = 0 for concurrency + coalesce only (no post-result cache).
 */
export async function getCachedOrFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs: number = DEFAULT_TTL_MS,
  authRetryDepth = 0
): Promise<T> {
  const ownerAtStart = cacheOwnerUid;
  const now = Date.now();
  if (ttlMs > 0) {
    const hit = cache.get(key);
    if (
      hit &&
      hit.expiresAt > now &&
      isCacheOwnerMatch(hit.uid)
    ) {
      return asSafeResult(hit.data as T);
    }
    if (hit && !isCacheOwnerMatch(hit.uid)) {
      cache.delete(key);
    }
  }

  const existing = inflight.get(key);
  // Only coalesce with the same auth owner — never join another user's in-flight read.
  if (existing && existing.uid === ownerAtStart) {
    return (existing.promise as Promise<T>).then(asSafeResult);
  }

  const generation = generations.get(key) ?? 0;

  const promise = withConcurrency(fetcher)
    .then((data) => {
      const stillSameOwner = cacheOwnerUid === ownerAtStart;
      const stillSameGeneration = (generations.get(key) ?? 0) === generation;
      if (!stillSameOwner || !stillSameGeneration) {
        // Logout / user switch / invalidate mid-flight: do not return prior-owner payload.
        if (authRetryDepth >= MAX_AUTH_RETRY) {
          throw new Error('Firestore read aborted after auth/cache invalidation');
        }
        return getCachedOrFetch(key, fetcher, ttlMs, authRetryDepth + 1);
      }
      if (ttlMs > 0) {
        cache.set(key, {
          expiresAt: Date.now() + ttlMs,
          data,
          uid: ownerAtStart,
        });
      }
      return data;
    })
    .finally(() => {
      // Do not wipe a newer coalesced fetch started after invalidate/auth switch.
      const current = inflight.get(key);
      if (current?.promise === promise) {
        inflight.delete(key);
      }
    });

  inflight.set(key, { promise, uid: ownerAtStart });
  return promise.then(asSafeResult);
}

/** Collection getAll with short TTL + in-flight coalesce. */
export async function getCachedCollection<T>(
  collectionKey: string,
  fetcher: () => Promise<T>,
  ttlMs: number = DEFAULT_TTL_MS
): Promise<T> {
  return getCachedOrFetch(collectionKey, fetcher, ttlMs);
}

/** Warm collection cache peek (no network). Returns a safe copy or null. */
export function peekCachedCollection<T>(collectionKey: string): T | null {
  const synced = peekSyncedItems(collectionKey);
  if (synced) return asSafeResult(synced as T);
  const hit = cache.get(collectionKey);
  if (!hit || hit.expiresAt <= Date.now()) return null;
  if (!isCacheOwnerMatch(hit.uid)) {
    cache.delete(collectionKey);
    return null;
  }
  return asSafeResult(hit.data as T);
}

/** Resolve a doc from a warm getAll cache to avoid an extra getDoc. */
export function findInCachedCollection<T extends { id?: string }>(
  collectionKey: string,
  id: string
): T | null {
  const list = peekCachedCollection<T[]>(collectionKey);
  if (!list) return null;
  const found = list.find((item) => item.id === id);
  return found ? asSafeResult(found) : null;
}

/** Single-doc / query read: concurrency + coalesce, no TTL cache. */
export async function gatedRead<T>(
  key: string,
  fetcher: () => Promise<T>
): Promise<T> {
  return getCachedOrFetch(key, fetcher, 0);
}

export function invalidateCollection(collectionKey: string): void {
  cache.delete(collectionKey);
  bumpGeneration(collectionKey);
  markSyncedStale(collectionKey);
}

export function invalidateCachePrefix(prefix: string): void {
  for (const key of knownKeys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
      bumpGeneration(key);
      markSyncedStale(key);
    }
  }
}

/** Drop every cached/in-flight keyed read (logout, user switch, hard refresh of gate). */
function resetMemoryCaches(): void {
  const keys = knownKeys();
  cache.clear();
  // Drop coalesced promises so a post-logout await cannot reuse pre-logout results.
  inflight.clear();
  syncedEntries.clear();
  syncedInflight.clear();
  pendingStaleKeys.clear();
  for (const key of keys) {
    bumpGeneration(key);
  }
}

export function invalidateAllCollections(): void {
  resetMemoryCaches();
  void clearPersistedEntries();
}

export type SyncedCollectionSource<T> = {
  fetchAll: () => Promise<T[]>;
  fetchChangedSince: (since: Date) => Promise<T[]>;
  countAll: () => Promise<number>;
  getUpdatedAt: (item: T) => unknown;
  keep?: (item: T) => boolean;
  compare?: (a: T, b: T) => number;
};

type SyncedEntry = {
  version: number;
  uid: string;
  items: Array<{ id?: string }>;
  fullAt: number;
  syncedAt: number;
  maxUpdatedAt: number;
  stale: boolean;
};

const syncedEntries = new Map<string, SyncedEntry>();
const syncedInflight = new Map<
  string,
  { promise: Promise<Array<{ id?: string }>>; uid: string }
>();
const pendingStaleKeys = new Set<string>();

function syncStorageKey(key: string): string {
  return SYNC_STORAGE_PREFIX + key;
}

export function toMillisSafe(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof value === 'object') {
    const candidate = value as {
      toMillis?: () => number;
      seconds?: unknown;
      nanoseconds?: unknown;
    };
    if (typeof candidate.toMillis === 'function') {
      try {
        return candidate.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof candidate.seconds === 'number') {
      const nanos = typeof candidate.nanoseconds === 'number' ? candidate.nanoseconds : 0;
      return candidate.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

function compareById(a: { id?: string }, b: { id?: string }): number {
  const left = a.id ?? '';
  const right = b.id ?? '';
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function currentAuthUid(): string | null {
  return auth.currentUser?.uid ?? null;
}

function persistSyncedEntry(key: string, entry: SyncedEntry): void {
  void writePersistedEntry(syncStorageKey(key), entry);
}

function markSyncedStale(key: string): void {
  pendingStaleKeys.add(key);
  const entry = syncedEntries.get(key);
  if (entry) {
    entry.stale = true;
    persistSyncedEntry(key, entry);
    return;
  }
  void readPersistedEntry<SyncedEntry>(syncStorageKey(key)).then((stored) => {
    if (!stored || syncedEntries.has(key)) return;
    stored.stale = true;
    return writePersistedEntry(syncStorageKey(key), stored);
  });
}

function peekSyncedItems(key: string): Array<{ id?: string }> | null {
  const entry = syncedEntries.get(key);
  if (!entry) return null;
  const uid = currentAuthUid();
  if (!uid || entry.uid !== uid) return null;
  const now = Date.now();
  if (entry.stale) return null;
  if (now - entry.syncedAt >= SYNC_FRESH_MS) return null;
  if (now - entry.fullAt >= SYNC_FULL_REFRESH_MS) return null;
  return entry.items;
}

export function removeFromSyncedCollection(key: string, ids: string[]): void {
  const entry = syncedEntries.get(key);
  if (entry && ids.length > 0) {
    const drop = new Set(ids);
    entry.items = entry.items.filter((item) => !item.id || !drop.has(item.id));
  }
  invalidateCollection(key);
}

async function loadSyncedEntry(key: string, uid: string): Promise<SyncedEntry | null> {
  const memory = syncedEntries.get(key);
  if (memory) {
    if (memory.uid === uid) return memory;
    syncedEntries.delete(key);
  }
  const stored = await readPersistedEntry<SyncedEntry>(syncStorageKey(key));
  if (
    !stored ||
    stored.version !== SYNC_STORAGE_VERSION ||
    stored.uid !== uid ||
    !Array.isArray(stored.items) ||
    typeof stored.fullAt !== 'number' ||
    typeof stored.syncedAt !== 'number'
  ) {
    return null;
  }
  if (currentAuthUid() !== uid) return null;
  const existing = syncedEntries.get(key);
  if (existing && existing.uid === uid) return existing;
  const loaded: SyncedEntry = { ...stored, stale: true };
  syncedEntries.set(key, loaded);
  return loaded;
}

function sortSynced<T extends { id?: string }>(
  items: T[],
  source: SyncedCollectionSource<T>
): T[] {
  return [...items].sort(source.compare ?? compareById);
}

function maxUpdatedAtOf<T>(items: T[], source: SyncedCollectionSource<T>): number {
  let max = 0;
  for (const item of items) {
    const ms = toMillisSafe(source.getUpdatedAt(item));
    if (ms > max) max = ms;
  }
  return max;
}

async function applyDelta<T extends { id?: string }>(
  entry: SyncedEntry,
  source: SyncedCollectionSource<T>,
  startedAt: number
): Promise<SyncedEntry | null> {
  const reference = entry.maxUpdatedAt > 0
    ? Math.min(entry.syncedAt, entry.maxUpdatedAt)
    : entry.syncedAt;
  const cutoff = new Date(Math.max(0, reference - SYNC_OVERLAP_MS));
  const [changed, total] = await Promise.all([
    source.fetchChangedSince(cutoff),
    source.countAll(),
  ]);
  const byId = new Map<string, T>();
  for (const item of entry.items as T[]) {
    if (item.id) byId.set(item.id, item);
  }
  for (const item of changed) {
    if (!item.id) continue;
    if (source.keep && !source.keep(item)) {
      byId.delete(item.id);
    } else {
      byId.set(item.id, item);
    }
  }
  if (byId.size !== total) return null;
  const items = sortSynced([...byId.values()], source);
  return {
    version: SYNC_STORAGE_VERSION,
    uid: entry.uid,
    items,
    fullAt: entry.fullAt,
    syncedAt: startedAt,
    maxUpdatedAt: Math.max(entry.maxUpdatedAt, maxUpdatedAtOf(changed, source)),
    stale: false,
  };
}

function commitSyncedEntry(
  key: string,
  uid: string,
  generation: number,
  entry: SyncedEntry
): void {
  if (currentAuthUid() !== uid) return;
  const changedMidFlight = (generations.get(key) ?? 0) !== generation;
  const finalEntry: SyncedEntry = changedMidFlight ? { ...entry, stale: true } : entry;
  syncedEntries.set(key, finalEntry);
  persistSyncedEntry(key, finalEntry);
}

async function runSync<T extends { id?: string }>(
  key: string,
  uid: string,
  source: SyncedCollectionSource<T>
): Promise<T[]> {
  const generation = generations.get(key) ?? 0;
  const entry = await loadSyncedEntry(key, uid);
  if (entry && pendingStaleKeys.has(key)) {
    entry.stale = true;
  }
  pendingStaleKeys.delete(key);
  const now = Date.now();
  if (entry && now - entry.fullAt < SYNC_FULL_REFRESH_MS) {
    if (!entry.stale && now - entry.syncedAt < SYNC_FRESH_MS) {
      return entry.items as T[];
    }
    const next = await withConcurrency(() => applyDelta(entry, source, now)).catch(
      (error: unknown) => {
        console.warn('Sincronização incremental falhou; recarregando lista completa.', error);
        return null;
      }
    );
    if (next) {
      commitSyncedEntry(key, uid, generation, next);
      return next.items as T[];
    }
  }
  const startedAt = Date.now();
  const fetched = await withConcurrency(source.fetchAll);
  const kept = source.keep ? fetched.filter(source.keep) : fetched;
  const items = sortSynced(kept, source);
  const fresh: SyncedEntry = {
    version: SYNC_STORAGE_VERSION,
    uid,
    items,
    fullAt: startedAt,
    syncedAt: startedAt,
    maxUpdatedAt: maxUpdatedAtOf(items, source),
    stale: false,
  };
  commitSyncedEntry(key, uid, generation, fresh);
  return items;
}

export async function getSyncedCollection<T extends { id?: string }>(
  key: string,
  source: SyncedCollectionSource<T>
): Promise<T[]> {
  const uid = currentAuthUid();
  if (!uid) {
    return withConcurrency(source.fetchAll);
  }
  if (uid !== cacheOwnerUid) {
    setFirestoreCacheAuthUid(uid);
  }
  const existing = syncedInflight.get(key);
  if (existing && existing.uid === uid) {
    return existing.promise.then((items) => asSafeResult(items as T[]));
  }
  const promise: Promise<Array<{ id?: string }>> = runSync(key, uid, source).finally(() => {
    if (syncedInflight.get(key)?.promise === promise) {
      syncedInflight.delete(key);
    }
  });
  syncedInflight.set(key, { promise, uid });
  return promise.then((items) => asSafeResult(items as T[]));
}
