const DEFAULT_TTL_MS = 60_000;
const MAX_CONCURRENT = 4;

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
  cacheOwnerUid = uid;
  invalidateAllCollections();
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
}

export function invalidateCachePrefix(prefix: string): void {
  for (const key of knownKeys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
      bumpGeneration(key);
    }
  }
}

/** Drop every cached/in-flight keyed read (logout, user switch, hard refresh of gate). */
export function invalidateAllCollections(): void {
  const keys = knownKeys();
  cache.clear();
  // Drop coalesced promises so a post-logout await cannot reuse pre-logout results.
  inflight.clear();
  for (const key of keys) {
    bumpGeneration(key);
  }
}
