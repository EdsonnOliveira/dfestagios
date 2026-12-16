import { Timestamp } from 'firebase/firestore';

const DB_NAME = 'df-estagios-firestore-cache';
const STORE_NAME = 'entries';
const DB_VERSION = 1;
const TIMESTAMP_TAG = '__dfFirestoreTimestamp';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function runRequest<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest
): Promise<T | null> {
  return openDb().then(
    (database) =>
      new Promise<T | null>((resolve) => {
        if (!database) {
          resolve(null);
          return;
        }
        try {
          const transaction = database.transaction(STORE_NAME, mode);
          const request = action(transaction.objectStore(STORE_NAME));
          request.onsuccess = () => resolve((request.result as T) ?? null);
          request.onerror = () => resolve(null);
          transaction.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      })
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function encodeValue(value: unknown): unknown {
  if (value instanceof Timestamp) {
    return { [TIMESTAMP_TAG]: [value.seconds, value.nanoseconds] };
  }
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(encodeValue);
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      out[key] = encodeValue(item);
    }
    return out;
  }
  return value;
}

function decodeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeValue);
  if (isPlainObject(value)) {
    const tagged = value[TIMESTAMP_TAG];
    if (
      Array.isArray(tagged) &&
      tagged.length === 2 &&
      typeof tagged[0] === 'number' &&
      typeof tagged[1] === 'number'
    ) {
      return new Timestamp(tagged[0], tagged[1]);
    }
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = decodeValue(item);
    }
    return out;
  }
  return value;
}

export async function readPersistedEntry<T>(key: string): Promise<T | null> {
  const raw = await runRequest<unknown>('readonly', (store) => store.get(key));
  if (raw === null || raw === undefined) return null;
  try {
    return decodeValue(raw) as T;
  } catch {
    return null;
  }
}

export async function writePersistedEntry(key: string, value: unknown): Promise<void> {
  let encoded: unknown;
  try {
    encoded = encodeValue(value);
  } catch {
    return;
  }
  await runRequest('readwrite', (store) => store.put(encoded, key));
}

export async function deletePersistedEntry(key: string): Promise<void> {
  await runRequest('readwrite', (store) => store.delete(key));
}

export async function clearPersistedEntries(): Promise<void> {
  await runRequest('readwrite', (store) => store.clear());
}
