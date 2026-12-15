import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { assertPanelUser } from '../lib/panelAuth';
import {
  NfseEmailStatus,
  NfseEmission,
  NfseOrigem,
  NfseStatus,
} from '../types/fisqal';

const ACTIVE_STATUSES: NfseStatus[] = [
  'pending',
  'authorized',
  'cancel_pending',
];

export function mensalidadeEmissionDocId(mensalidadeId: string): string {
  return `mensalidade_${mensalidadeId}`;
}

function mapEmission(
  id: string,
  data: Record<string, unknown>
): NfseEmission {
  const toDate = (value: unknown): Date => {
    if (
      value &&
      typeof value === 'object' &&
      'toDate' in value &&
      typeof (value as { toDate: () => Date }).toDate === 'function'
    ) {
      return (value as { toDate: () => Date }).toDate();
    }
    return new Date();
  };
  return {
    id,
    clienteId: String(data.clienteId ?? ''),
    mensalidadeId: data.mensalidadeId
      ? String(data.mensalidadeId)
      : undefined,
    origem: data.origem ? (String(data.origem) as NfseOrigem) : undefined,
    emailStatus: data.emailStatus
      ? (String(data.emailStatus) as NfseEmailStatus)
      : undefined,
    dpsId: String(data.dpsId ?? ''),
    status: String(data.status ?? 'pending') as NfseStatus,
    numeroDps: String(data.numeroDps ?? ''),
    serieDps: String(data.serieDps ?? ''),
    dataCompetencia: String(data.dataCompetencia ?? ''),
    valorServico: Number(data.valorServico ?? 0),
    chaveAcesso: data.chaveAcesso ? String(data.chaveAcesso) : undefined,
    discriminacao: data.discriminacao ? String(data.discriminacao) : undefined,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export const nfseService = {
  async getByCliente(clienteId: string): Promise<NfseEmission[]> {
    await assertPanelUser();
    const q = query(
      collection(db, 'nfseEmissions'),
      where('clienteId', '==', clienteId)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      mapEmission(d.id, d.data() as Record<string, unknown>)
    );
    return list.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );
  },

  async getActiveByMensalidadeId(
    mensalidadeId: string
  ): Promise<NfseEmission | null> {
    await assertPanelUser();
    const fixedRef = doc(
      db,
      'nfseEmissions',
      mensalidadeEmissionDocId(mensalidadeId)
    );
    const fixedSnap = await getDoc(fixedRef);
    if (fixedSnap.exists()) {
      const fixed = mapEmission(
        fixedSnap.id,
        fixedSnap.data() as Record<string, unknown>
      );
      if (ACTIVE_STATUSES.includes(fixed.status)) {
        return fixed;
      }
    }

    const q = query(
      collection(db, 'nfseEmissions'),
      where('mensalidadeId', '==', mensalidadeId)
    );
    const snap = await getDocs(q);
    const list = snap.docs
      .map((d) => mapEmission(d.id, d.data() as Record<string, unknown>))
      .filter((item) => ACTIVE_STATUSES.includes(item.status));
    if (list.length === 0) return null;
    return list.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    )[0];
  },

  async create(
    data: Omit<NfseEmission, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<string> {
    await assertPanelUser();
    const docRef = await addDoc(collection(db, 'nfseEmissions'), {
      ...data,
      mensalidadeId: data.mensalidadeId ?? null,
      origem: data.origem ?? null,
      emailStatus: data.emailStatus ?? null,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    return docRef.id;
  },

  async createForMensalidade(
    mensalidadeId: string,
    data: Omit<NfseEmission, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<{ id: string; created: boolean; existing?: NfseEmission }> {
    await assertPanelUser();
    const ref = doc(
      db,
      'nfseEmissions',
      mensalidadeEmissionDocId(mensalidadeId)
    );
    return runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      if (snap.exists()) {
        const existing = mapEmission(
          snap.id,
          snap.data() as Record<string, unknown>
        );
        if (ACTIVE_STATUSES.includes(existing.status)) {
          return { id: snap.id, created: false, existing };
        }
      }
      const now = Timestamp.now();
      const createdAt =
        snap.exists() && snap.data()?.createdAt
          ? snap.data()?.createdAt
          : now;
      transaction.set(ref, {
        ...data,
        mensalidadeId,
        origem: data.origem ?? null,
        emailStatus: data.emailStatus ?? null,
        createdAt,
        updatedAt: now,
      });
      return { id: ref.id, created: true };
    });
  },

  async updateStatus(
    id: string,
    status: NfseStatus,
    chaveAcesso?: string
  ): Promise<void> {
    await assertPanelUser();
    const ref = doc(db, 'nfseEmissions', id);
    await updateDoc(ref, {
      status,
      ...(chaveAcesso ? { chaveAcesso } : {}),
      updatedAt: Timestamp.now(),
    });
  },

  async updateEmailStatus(
    id: string,
    emailStatus: NfseEmailStatus
  ): Promise<void> {
    await assertPanelUser();
    const ref = doc(db, 'nfseEmissions', id);
    await updateDoc(ref, {
      emailStatus,
      updatedAt: Timestamp.now(),
    });
  },

  async updateByDpsId(
    dpsId: string,
    status: NfseStatus,
    chaveAcesso?: string
  ): Promise<void> {
    await assertPanelUser();
    const q = query(
      collection(db, 'nfseEmissions'),
      where('dpsId', '==', dpsId)
    );
    const snap = await getDocs(q);
    await Promise.all(
      snap.docs.map((d) =>
        updateDoc(d.ref, {
          status,
          ...(chaveAcesso ? { chaveAcesso } : {}),
          updatedAt: Timestamp.now(),
        })
      )
    );
  },
};
