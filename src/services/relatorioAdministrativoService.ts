import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit as limitDocs,
  orderBy,
  query,
  QueryConstraint,
  QueryDocumentSnapshot,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  FIRESTORE_CACHE_KEYS,
  getCachedOrFetch,
  invalidateCachePrefix,
} from '../lib/firestoreReadGate';
import { assertPanelUser } from '../lib/panelAuth';
import { getTodayIsoDate } from '../lib/relatorioAdministrativo';
import type { RelatorioAdministrativoEvento } from '../types/firebase';

function parseFirestoreDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function mapEvento(
  id: string,
  data: Record<string, unknown>
): RelatorioAdministrativoEvento {
  return {
    id,
    tipo: data.tipo as RelatorioAdministrativoEvento['tipo'],
    dataRegistro: String(data.dataRegistro ?? ''),
    clienteId: String(data.clienteId ?? ''),
    clienteNome: String(data.clienteNome ?? ''),
    estagiarioId: String(data.estagiarioId ?? ''),
    estagiarioNome: String(data.estagiarioNome ?? ''),
    dataReferencia: String(data.dataReferencia ?? ''),
    haveraReposicao:
      data.haveraReposicao === true
        ? true
        : data.haveraReposicao === false
          ? false
          : null,
    createdAt: parseFirestoreDate(data.createdAt),
    updatedAt: parseFirestoreDate(data.updatedAt),
  };
}

async function getEventosByDataRegistroRaw(
  dataRegistro: string
): Promise<RelatorioAdministrativoEvento[]> {
  const q = query(
    collection(db, 'relatorioAdministrativoEventos'),
    where('dataRegistro', '==', dataRegistro)
  );
  const snapshot = await getDocs(q);
  return snapshot.docs
    .map((item) => mapEvento(item.id, item.data() as Record<string, unknown>))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

async function findEventoDuplicado(
  dataRegistro: string,
  tipo: RelatorioAdministrativoEvento['tipo'],
  clienteId: string,
  estagiarioId: string
): Promise<RelatorioAdministrativoEvento | null> {
  const eventos = await getEventosByDataRegistroRaw(dataRegistro);
  return (
    eventos.find(
      (item) =>
        item.tipo === tipo &&
        item.clienteId === clienteId &&
        item.estagiarioId === estagiarioId
    ) ?? null
  );
}

export const relatorioAdministrativoService = {
  async getByEstagiarioId(estagiarioId: string): Promise<RelatorioAdministrativoEvento[]> {
    const q = query(collection(db, 'relatorioAdministrativoEventos'), where('estagiarioId', '==', estagiarioId));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((item) => mapEvento(item.id, item.data() as Record<string, unknown>));
  },
  async logContrato(params: {
    clienteId: string;
    clienteNome: string;
    estagiarioId: string;
    estagiarioNome: string;
    dataInicio: string;
    dataRegistro?: string;
  }): Promise<RelatorioAdministrativoEvento | null> {
    await assertPanelUser();
    const dataRegistro = params.dataRegistro ?? getTodayIsoDate();
    const duplicado = await findEventoDuplicado(
      dataRegistro,
      'contrato',
      params.clienteId,
      params.estagiarioId
    );
    if (duplicado) return duplicado;

    const now = new Date();
    const payload = {
      tipo: 'contrato' as const,
      dataRegistro,
      clienteId: params.clienteId,
      clienteNome: params.clienteNome.trim(),
      estagiarioId: params.estagiarioId,
      estagiarioNome: params.estagiarioNome.trim(),
      dataReferencia: params.dataInicio.trim(),
      createdAt: now,
      updatedAt: now,
    };
    const docRef = await addDoc(collection(db, 'relatorioAdministrativoEventos'), payload);
    invalidateCachePrefix(FIRESTORE_CACHE_KEYS.relatorioHistoricoDatas);
    return { id: docRef.id, ...payload };
  },

  async logRescisao(params: {
    clienteId: string;
    clienteNome: string;
    estagiarioId: string;
    estagiarioNome: string;
    dataSaida: string;
    haveraReposicao?: boolean | null;
    dataRegistro?: string;
  }): Promise<RelatorioAdministrativoEvento | null> {
    await assertPanelUser();
    const dataRegistro = params.dataRegistro ?? getTodayIsoDate();
    const duplicado = await findEventoDuplicado(
      dataRegistro,
      'rescisao',
      params.clienteId,
      params.estagiarioId
    );
    if (duplicado) {
      if (
        params.haveraReposicao !== undefined &&
        params.haveraReposicao !== null &&
        duplicado.haveraReposicao !== params.haveraReposicao
      ) {
        await updateDoc(doc(db, 'relatorioAdministrativoEventos', duplicado.id!), {
          haveraReposicao: params.haveraReposicao,
          updatedAt: new Date(),
        });
        return {
          ...duplicado,
          haveraReposicao: params.haveraReposicao,
          updatedAt: new Date(),
        };
      }
      return duplicado;
    }

    const now = new Date();
    const payload = {
      tipo: 'rescisao' as const,
      dataRegistro,
      clienteId: params.clienteId,
      clienteNome: params.clienteNome.trim(),
      estagiarioId: params.estagiarioId,
      estagiarioNome: params.estagiarioNome.trim(),
      dataReferencia: params.dataSaida.trim(),
      haveraReposicao: params.haveraReposicao ?? null,
      createdAt: now,
      updatedAt: now,
    };
    const docRef = await addDoc(collection(db, 'relatorioAdministrativoEventos'), payload);
    invalidateCachePrefix(FIRESTORE_CACHE_KEYS.relatorioHistoricoDatas);
    return { id: docRef.id, ...payload };
  },

  async clearReposicaoPendenteNoRelatorio(params: {
    clienteId: string;
    estagiarioId?: string;
    estagiarioNome: string;
  }): Promise<void> {
    await assertPanelUser();
    const q = query(
      collection(db, 'relatorioAdministrativoEventos'),
      where('clienteId', '==', params.clienteId),
      where('tipo', '==', 'rescisao')
    );
    const snapshot = await getDocs(q);
    const normalizedNome = params.estagiarioNome.trim().toLowerCase();
    const match = snapshot.docs
      .map((item) => mapEvento(item.id, item.data() as Record<string, unknown>))
      .filter((item) => {
        if (item.haveraReposicao !== true) return false;
        if (params.estagiarioId && item.estagiarioId === params.estagiarioId) return true;
        return item.estagiarioNome.trim().toLowerCase() === normalizedNome;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

    if (!match?.id) return;

    await updateDoc(doc(db, 'relatorioAdministrativoEventos', match.id), {
      haveraReposicao: false,
      updatedAt: new Date(),
    });
  },

  async updateRescisaoReposicao(params: {
    clienteId: string;
    clienteNome: string;
    estagiarioId: string;
    estagiarioNome: string;
    haveraReposicao: boolean;
    dataSaida?: string;
    dataRegistro?: string;
  }): Promise<void> {
    await assertPanelUser();
    const dataRegistro = params.dataRegistro ?? getTodayIsoDate();
    const eventos = await getEventosByDataRegistroRaw(dataRegistro);
    const match = eventos
      .filter(
        (item) =>
          item.tipo === 'rescisao' &&
          item.clienteId === params.clienteId &&
          item.estagiarioId === params.estagiarioId
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

    if (match?.id) {
      await updateDoc(doc(db, 'relatorioAdministrativoEventos', match.id), {
        haveraReposicao: params.haveraReposicao,
        updatedAt: new Date(),
      });
      return;
    }

    await this.logRescisao({
      clienteId: params.clienteId,
      clienteNome: params.clienteNome,
      estagiarioId: params.estagiarioId,
      estagiarioNome: params.estagiarioNome,
      dataSaida: params.dataSaida ?? dataRegistro,
      haveraReposicao: params.haveraReposicao,
      dataRegistro,
    });
  },

  async getByDataRegistro(dataRegistro: string): Promise<RelatorioAdministrativoEvento[]> {
    await assertPanelUser();
    return getEventosByDataRegistroRaw(dataRegistro);
  },

  async getByPeriodo(
    dataInicio: string,
    dataFim: string
  ): Promise<RelatorioAdministrativoEvento[]> {
    await assertPanelUser();
    const start = dataInicio.trim();
    const end = dataFim.trim();
    if (!start || !end) return [];
    const q = query(
      collection(db, 'relatorioAdministrativoEventos'),
      where('dataRegistro', '>=', start),
      where('dataRegistro', '<=', end),
      orderBy('dataRegistro', 'asc')
    );
    const snapshot = await getDocs(q);
    return snapshot.docs
      .map((item) => mapEvento(item.id, item.data() as Record<string, unknown>))
      .sort((a, b) => {
        const byDate = a.dataRegistro.localeCompare(b.dataRegistro);
        if (byDate !== 0) return byDate;
        return a.createdAt.getTime() - b.createdAt.getTime();
      });
  },

  async getHistoricoDatas(limit = 90): Promise<string[]> {
    await assertPanelUser();
    return getCachedOrFetch(
      `${FIRESTORE_CACHE_KEYS.relatorioHistoricoDatas}:${limit}`,
      async () => {
        const pageSize = 200;
        const dates = new Set<string>();
        let cursor: QueryDocumentSnapshot | null = null;
        while (dates.size < limit) {
          const constraints: QueryConstraint[] = [orderBy('dataRegistro', 'desc')];
          if (cursor) constraints.push(startAfter(cursor));
          constraints.push(limitDocs(pageSize));
          const snapshot = await getDocs(
            query(collection(db, 'relatorioAdministrativoEventos'), ...constraints)
          );
          for (const item of snapshot.docs) {
            const data = item.data() as Record<string, unknown>;
            const date = String(data.dataRegistro ?? '');
            if (date) dates.add(date);
            if (dates.size >= limit) break;
          }
          if (snapshot.docs.length < pageSize) break;
          cursor = snapshot.docs[snapshot.docs.length - 1];
        }
        return Array.from(dates);
      },
      10 * 60_000
    );
  },

  async updateEvento(
    eventoId: string,
    data: {
      clienteNome?: string;
      estagiarioNome?: string;
      dataReferencia?: string;
      haveraReposicao?: boolean | null;
    }
  ): Promise<void> {
    await assertPanelUser();
    const payload: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    if (data.clienteNome !== undefined) payload.clienteNome = data.clienteNome.trim();
    if (data.estagiarioNome !== undefined) payload.estagiarioNome = data.estagiarioNome.trim();
    if (data.dataReferencia !== undefined) payload.dataReferencia = data.dataReferencia.trim();
    if (data.haveraReposicao !== undefined) payload.haveraReposicao = data.haveraReposicao;
    await updateDoc(doc(db, 'relatorioAdministrativoEventos', eventoId), payload);
  },

  async deleteEvento(eventoId: string): Promise<void> {
    await assertPanelUser();
    await deleteDoc(doc(db, 'relatorioAdministrativoEventos', eventoId));
    invalidateCachePrefix(FIRESTORE_CACHE_KEYS.relatorioHistoricoDatas);
  },

  async deleteEventosByDataRegistro(dataRegistro: string): Promise<number> {
    await assertPanelUser();
    const eventos = await getEventosByDataRegistroRaw(dataRegistro);
    if (eventos.length === 0) return 0;
    const batch = writeBatch(db);
    for (const evento of eventos) {
      if (evento.id) {
        batch.delete(doc(db, 'relatorioAdministrativoEventos', evento.id));
      }
    }
    await batch.commit();
    invalidateCachePrefix(FIRESTORE_CACHE_KEYS.relatorioHistoricoDatas);
    return eventos.length;
  },
};
