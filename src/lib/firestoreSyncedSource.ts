import {
  collection,
  DocumentData,
  getCountFromServer,
  getDocs,
  query,
  QueryConstraint,
  QuerySnapshot,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import type { SyncedCollectionSource } from './firestoreReadGate';

export function createCollectionSource<T extends { id?: string }>(options: {
  collectionName: string;
  mapDoc: (id: string, data: DocumentData) => T;
  filters?: () => QueryConstraint[];
  keep?: (item: T) => boolean;
  compare?: (a: T, b: T) => number;
  getUpdatedAt?: (item: T) => unknown;
}): SyncedCollectionSource<T> {
  const baseQuery = () => {
    const ref = collection(db, options.collectionName);
    return options.filters ? query(ref, ...options.filters()) : query(ref);
  };
  const mapSnapshot = (snapshot: QuerySnapshot<DocumentData>): T[] =>
    snapshot.docs.map((docSnap) => options.mapDoc(docSnap.id, docSnap.data()));
  return {
    fetchAll: async () => mapSnapshot(await getDocs(baseQuery())),
    fetchChangedSince: async (since: Date) =>
      mapSnapshot(
        await getDocs(
          query(
            collection(db, options.collectionName),
            where('updatedAt', '>=', Timestamp.fromDate(since))
          )
        )
      ),
    countAll: async () => {
      const snapshot = await getCountFromServer(baseQuery());
      return snapshot.data().count;
    },
    getUpdatedAt:
      options.getUpdatedAt ??
      ((item: T) => (item as { updatedAt?: unknown }).updatedAt),
    keep: options.keep,
    compare: options.compare,
  };
}
