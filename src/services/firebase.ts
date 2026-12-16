import {
  collection,
  addDoc,
  getDocs,
  getDoc,
  doc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  arrayUnion,
} from 'firebase/firestore';
import {
  browserSessionPersistence,
  indexedDBLocalPersistence,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  setPersistence,
  User as FirebaseUser
} from 'firebase/auth';
import { db, auth } from '../lib/firebase';
import {
  FIRESTORE_CACHE_KEYS,
  findInCachedCollection,
  gatedRead,
  getCachedCollection,
  getCachedOrFetch,
  invalidateAllCollections,
  invalidateCachePrefix,
  invalidateCollection,
  peekCachedCollection,
  removeFromSyncedCollection,
  getSyncedCollection,
  setFirestoreCacheAuthUid,
  VINCULACOES_CACHE_PREFIX,
} from '../lib/firestoreReadGate';
import { createCollectionSource } from '../lib/firestoreSyncedSource';
import { Estagiario, EstagiarioWithCompanyEntry, Grupo, Cliente, Entrevista, EntrevistaCandidato, ClienteContratoLink, FichaRescisaoCopia, ReposicaoPendente, VinculacaoEstagiario } from '../types/firebase';
import { isPanelAdminEmail } from '../constants/admin';
import { assertPanelUser } from '../lib/panelAuth';
import { safeHttpUrl, safeWhatsAppUrl } from '../lib/safeExternalUrl';

function parseFirestoreDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string') return new Date(value);
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}
import { mensalidadesService } from './mensalidadesService';

const estagiariosSource = createCollectionSource<Estagiario>({
  collectionName: 'estagiarios',
  mapDoc: (id, data) => ({ id, ...data }) as Estagiario,
});

const clientesSource = createCollectionSource<Cliente>({
  collectionName: 'clientes',
  mapDoc: (id, data) => ({ id, ...data }) as Cliente,
});

const entrevistasSource = createCollectionSource<Entrevista>({
  collectionName: 'entrevistas',
  mapDoc: (id, data) => ({ id, ...data }) as Entrevista,
});

const entrevistaCandidatosSource = createCollectionSource<EntrevistaCandidato>({
  collectionName: 'entrevistaCandidatos',
  mapDoc: (id, data) => ({ id, ...data }) as EntrevistaCandidato,
});

const clienteContratoLinksSource = createCollectionSource<ClienteContratoLink>({
  collectionName: 'clienteContratoLinks',
  mapDoc: (id, data) => ({ id, ...data }) as ClienteContratoLink,
});

type VinculacaoAtivaRow = {
  id: string;
  clienteId: string;
  estagiarioId: string;
  status: string;
  updatedAt: unknown;
};

const vinculacoesAtivasSource = createCollectionSource<VinculacaoAtivaRow>({
  collectionName: 'vinculacoes',
  mapDoc: (id, data) => ({
    id,
    clienteId: String(data.clienteId ?? ''),
    estagiarioId: String(data.estagiarioId ?? ''),
    status: String(data.status ?? ''),
    updatedAt: data.updatedAt ?? null,
  }),
  filters: () => [where('status', '==', 'ativo')],
  keep: (item) => item.status === 'ativo',
});

export const estagiariosService = {
  async getByCpf(cpf: string): Promise<Estagiario[]> {
    await assertPanelUser();
    const digits = cpf.replace(/\D/g, '');
    if (digits.length !== 11) return [];
    const masked = digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    const q = query(collection(db, 'estagiarios'), where('cpf', 'in', [digits, masked]));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) as Estagiario[];
  },
  async add(estagiario: Omit<Estagiario, 'id' | 'createdAt' | 'updatedAt'>) {
    await assertPanelUser();
    const now = new Date();
    try {
      const docRef = await addDoc(collection(db, 'estagiarios'), {
        ...estagiario,
        createdAt: now,
        updatedAt: now
      });
      invalidateCollection(FIRESTORE_CACHE_KEYS.estagiarios);
      return docRef.id;
    } catch (error) {
      console.error('Erro ao adicionar estagiário:', error);
      throw error;
    }
  },

  async getAll() {
    await assertPanelUser();
    return getSyncedCollection(FIRESTORE_CACHE_KEYS.estagiarios, estagiariosSource);
  },

  async getByFilters(filters: {
    nome?: string;
    cidade?: string;
    bairro?: string;
    curso?: string;
    escolaridade?: string;
  }) {
    await assertPanelUser();
    const constraints = [];

    if (filters.nome) {
      constraints.push(where('nome', '>=', filters.nome));
      constraints.push(where('nome', '<=', filters.nome + '\uf8ff'));
    }

    if (filters.cidade) {
      constraints.push(where('cidade', '==', filters.cidade));
    }

    if (filters.curso) {
      constraints.push(where('grauInstrucao', '==', filters.curso));
    }

    if (filters.escolaridade) {
      constraints.push(where('grauInstrucao', '==', filters.escolaridade));
    }

    let q;
    if (constraints.length > 0) {
      q = query(collection(db, 'estagiarios'), ...constraints, orderBy('createdAt', 'desc'));
    } else {
      q = query(collection(db, 'estagiarios'), orderBy('createdAt', 'desc'));
    }

    const querySnapshot = await getDocs(q);
    let results = querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Estagiario[];

    if (filters.bairro) {
      results = results.filter(estagiario =>
        estagiario.bairro?.toLowerCase().includes(filters.bairro!.toLowerCase())
      );
    }

    return results;
  },

  async update(id: string, data: Partial<Estagiario>) {
    await assertPanelUser();
    const docRef = doc(db, 'estagiarios', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date()
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.estagiarios);
  },

  async getById(id: string): Promise<Estagiario | null> {
    const fromCache = findInCachedCollection<Estagiario>(
      FIRESTORE_CACHE_KEYS.estagiarios,
      id
    );
    if (fromCache) return fromCache;
    return gatedRead(`estagiarios/${id}`, async () => {
      const docRef = doc(db, 'estagiarios', id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Estagiario;
    });
  },

  async getByAuthUid(authUid: string): Promise<Estagiario | null> {
    if (!authUid.trim()) return null;
    const current = auth.currentUser;
    if (
      !current ||
      (current.uid !== authUid && !isPanelAdminEmail(current.email))
    ) {
      throw new Error('Não autorizado a consultar este cadastro.');
    }
    const q = query(collection(db, 'estagiarios'), where('authUid', '==', authUid));
    const querySnapshot = await getDocs(q);
    if (querySnapshot.empty) return null;
    const docSnap = querySnapshot.docs[0];
    return {
      id: docSnap.id,
      ...docSnap.data(),
    } as Estagiario;
  },

  async toggleStatus(id: string, currentStatus: 'ativo' | 'inativo', motivoInativacao?: string) {
    await assertPanelUser();
    const docRef = doc(db, 'estagiarios', id);
    const newStatus = currentStatus === 'ativo' ? 'inativo' : 'ativo';
    const updateData: {
      status: 'ativo' | 'inativo';
      updatedAt: Date;
      motivoInativacao?: string;
    } = {
      status: newStatus,
      updatedAt: new Date()
    };
    
    if (newStatus === 'inativo' && motivoInativacao) {
      updateData.motivoInativacao = motivoInativacao;
    } else if (newStatus === 'ativo') {
      updateData.motivoInativacao = '';
    }
    
    await updateDoc(docRef, updateData);
    invalidateCollection(FIRESTORE_CACHE_KEYS.estagiarios);
    return newStatus;
  },

  async delete(id: string) {
    await assertPanelUser();
    const docRef = doc(db, 'estagiarios', id);
    await deleteDoc(docRef);
    removeFromSyncedCollection(FIRESTORE_CACHE_KEYS.estagiarios, [id]);
  }
};

export const authService = {
  async signIn(email: string, password: string, remember = true) {
    try {
      await setPersistence(
        auth,
        remember ? indexedDBLocalPersistence : browserSessionPersistence
      );
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      return userCredential.user;
    } catch (error) {
      console.error('Erro no login:', error);
      throw error;
    }
  },

  async signOut() {
    try {
      // Drop in-memory Firestore reads before/while session ends (cross-user leak).
      setFirestoreCacheAuthUid(null);
      invalidateAllCollections();
      await signOut(auth);
    } catch (error) {
      console.error('Erro no logout:', error);
      throw error;
    }
  },

  onAuthStateChanged(callback: (user: FirebaseUser | null) => void) {
    return onAuthStateChanged(auth, (user) => {
      setFirestoreCacheAuthUid(user?.uid ?? null);
      callback(user);
    });
  },

  getCurrentUser() {
    return auth.currentUser;
  }
};

export const gruposService = {
  async getPublic(): Promise<Grupo[]> {
    return getCachedCollection(
      FIRESTORE_CACHE_KEYS.gruposPublic,
      async () => {
        try {
          const res = await fetch('/api/public/grupos');
          const body = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            grupos?: Array<{
              id: string;
              titulo: string;
              link: string;
              createdAt: string | null;
              updatedAt: string | null;
            }>;
          };
          if (res.ok && body.ok && Array.isArray(body.grupos)) {
            return body.grupos.map((grupo) => ({
              id: grupo.id,
              titulo: grupo.titulo,
              link: grupo.link,
              createdAt: grupo.createdAt ? new Date(grupo.createdAt) : new Date(0),
              updatedAt: grupo.updatedAt ? new Date(grupo.updatedAt) : new Date(0),
            })) as Grupo[];
          }
        } catch (error) {
          console.error('Erro ao carregar grupos públicos:', error);
        }
        const querySnapshot = await getDocs(collection(db, 'grupos'));
        return querySnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as Grupo[];
      },
      10 * 60_000
    );
  },

  async getAll() {
    return getCachedCollection(FIRESTORE_CACHE_KEYS.grupos, async () => {
      const querySnapshot = await getDocs(collection(db, 'grupos'));
      return querySnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Grupo[];
    });
  },

  async add(grupo: Omit<Grupo, 'id' | 'createdAt' | 'updatedAt'>) {
    await assertPanelUser();
    const safeLink = safeWhatsAppUrl(String(grupo.link || ''));
    if (!safeLink) {
      throw new Error('Link do grupo deve ser um URL válido do WhatsApp.');
    }
    const now = new Date();
    try {
      const docRef = await addDoc(collection(db, 'grupos'), {
        ...grupo,
        link: safeLink,
        createdAt: now,
        updatedAt: now
      });
      invalidateCollection(FIRESTORE_CACHE_KEYS.grupos);
      invalidateCollection(FIRESTORE_CACHE_KEYS.gruposPublic);
      return docRef.id;
    } catch (error) {
      console.error('Erro ao adicionar grupo:', error);
      throw error;
    }
  },

  async update(id: string, data: Partial<Grupo>) {
    await assertPanelUser();
    const patch: Partial<Grupo> & { updatedAt: Date } = {
      ...data,
      updatedAt: new Date(),
    };
    if (data.link !== undefined) {
      const safeLink = safeWhatsAppUrl(String(data.link || ''));
      if (!safeLink) {
        throw new Error('Link do grupo deve ser um URL válido do WhatsApp.');
      }
      patch.link = safeLink;
    }
    const docRef = doc(db, 'grupos', id);
    await updateDoc(docRef, patch);
    invalidateCollection(FIRESTORE_CACHE_KEYS.grupos);
    invalidateCollection(FIRESTORE_CACHE_KEYS.gruposPublic);
  },

  async delete(id: string) {
    await assertPanelUser();
    const docRef = doc(db, 'grupos', id);
    await deleteDoc(docRef);
    invalidateCollection(FIRESTORE_CACHE_KEYS.grupos);
    invalidateCollection(FIRESTORE_CACHE_KEYS.gruposPublic);
  }
};

export const clientesService = {
  async add(cliente: Omit<Cliente, 'id' | 'createdAt' | 'updatedAt'>) {
    await assertPanelUser();
    const now = new Date();
    try {
      const docRef = await addDoc(collection(db, 'clientes'), {
        ...cliente,
        createdAt: now,
        updatedAt: now
      });
      invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
      return docRef.id;
    } catch (error) {
      console.error('Erro ao adicionar cliente:', error);
      throw error;
    }
  },

  async getAll() {
    await assertPanelUser();
    return getSyncedCollection(FIRESTORE_CACHE_KEYS.clientes, clientesSource);
  },

  async getById(id: string): Promise<Cliente | null> {
    await assertPanelUser();
    const fromCache = findInCachedCollection<Cliente>(
      FIRESTORE_CACHE_KEYS.clientes,
      id
    );
    if (fromCache) return fromCache;
    return gatedRead(`clientes/${id}`, async () => {
      const docRef = doc(db, 'clientes', id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Cliente;
    });
  },

  async getByFilters(filters: {
    razaoSocial?: string;
    nomeFantasia?: string;
    cidade?: string;
    bairro?: string;
    status?: string;
  }) {
    await assertPanelUser();
    const constraints = [];

    if (filters.razaoSocial) {
      constraints.push(where('razaoSocial', '>=', filters.razaoSocial));
      constraints.push(where('razaoSocial', '<=', filters.razaoSocial + '\uf8ff'));
    }

    if (filters.nomeFantasia) {
      constraints.push(where('nomeFantasia', '>=', filters.nomeFantasia));
      constraints.push(where('nomeFantasia', '<=', filters.nomeFantasia + '\uf8ff'));
    }

    if (filters.cidade) {
      constraints.push(where('cidade', '==', filters.cidade));
    }

    if (filters.status) {
      constraints.push(where('status', '==', filters.status));
    }

    let q;
    if (constraints.length > 0) {
      q = query(collection(db, 'clientes'), ...constraints, orderBy('createdAt', 'desc'));
    } else {
      q = query(collection(db, 'clientes'), orderBy('createdAt', 'desc'));
    }

    const querySnapshot = await getDocs(q);
    let results = querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Cliente[];

    if (filters.bairro) {
      results = results.filter(cliente =>
        cliente.bairro?.toLowerCase().includes(filters.bairro!.toLowerCase())
      );
    }

    return results;
  },

  async update(id: string, data: Partial<Cliente>) {
    await assertPanelUser();
    const docRef = doc(db, 'clientes', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date()
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
  },

  async addReposicaoPendente(
    clienteId: string,
    reposicao: Omit<ReposicaoPendente, 'id'>
  ): Promise<ReposicaoPendente> {
    await assertPanelUser();
    const clienteRef = doc(db, 'clientes', clienteId);
    const snap = await getDoc(clienteRef);
    if (!snap.exists()) {
      throw new Error('Cliente não encontrado');
    }
    const clienteData = snap.data() as Cliente;
    const filialId = reposicao.filialId?.trim();
    const estagiarioId = reposicao.estagiarioId?.trim();
    const entry: ReposicaoPendente = {
      id:
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}`,
      estagiarioNome: reposicao.estagiarioNome.trim(),
      dataSaida: reposicao.dataSaida.trim(),
      ...(estagiarioId ? { estagiarioId } : {}),
      ...(filialId ? { filialId } : {}),
    };
    const reposicoesPendentes = [...(clienteData.reposicoesPendentes ?? []), entry];
    await updateDoc(clienteRef, {
      reposicoesPendentes,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
    return entry;
  },

  async resolveReposicaoPendente(clienteId: string, filialId?: string): Promise<boolean> {
    const clienteRef = doc(db, 'clientes', clienteId);
    const snap = await getDoc(clienteRef);
    if (!snap.exists()) return false;
    const clienteData = snap.data() as Cliente;
    const pending = clienteData.reposicoesPendentes ?? [];
    if (pending.length === 0) return false;

    const normalizedFilialId = filialId?.trim() || '';
    let indexToRemove = pending.findIndex(
      (item) => (item.filialId?.trim() || '') === normalizedFilialId
    );
    if (indexToRemove === -1) {
      indexToRemove = 0;
    }

    const reposicoesPendentes = pending.filter((_, index) => index !== indexToRemove);
    await updateDoc(clienteRef, {
      reposicoesPendentes,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
    return true;
  },

  async registrarFichaRescisaoCopiada(
    clienteId: string,
    ficha: Omit<FichaRescisaoCopia, 'id' | 'status' | 'copiadoEm' | 'concluidaEm'>
  ): Promise<FichaRescisaoCopia> {
    await assertPanelUser();
    const clienteRef = doc(db, 'clientes', clienteId);
    const snap = await getDoc(clienteRef);
    if (!snap.exists()) {
      throw new Error('Cliente não encontrado');
    }
    const clienteData = snap.data() as Cliente;
    const estagiarioId = ficha.estagiarioId?.trim();
    const now = new Date().toISOString();
    const fichas = [...(clienteData.fichasRescisao ?? [])];
    const pendingIndex = fichas.findIndex(
      (item) =>
        item.status === 'pendente' &&
        ((estagiarioId && item.estagiarioId === estagiarioId) ||
          (!estagiarioId &&
            item.estagiarioNome.trim().toLowerCase() === ficha.estagiarioNome.trim().toLowerCase()))
    );
    if (pendingIndex >= 0) {
      const current = fichas[pendingIndex];
      fichas[pendingIndex] = {
        ...current,
        estagiarioNome: ficha.estagiarioNome.trim(),
        copiadoEm: now,
        ...(ficha.cpf?.trim() ? { cpf: ficha.cpf.trim() } : {}),
        ...(ficha.dataInicio?.trim() ? { dataInicio: ficha.dataInicio.trim() } : {}),
      };
      await updateDoc(clienteRef, {
        fichasRescisao: fichas,
        updatedAt: new Date(),
      });
      invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
      return fichas[pendingIndex];
    }
    const entry: FichaRescisaoCopia = {
      id:
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}`,
      estagiarioNome: ficha.estagiarioNome.trim(),
      status: 'pendente',
      copiadoEm: now,
      ...(estagiarioId ? { estagiarioId } : {}),
      ...(ficha.cpf?.trim() ? { cpf: ficha.cpf.trim() } : {}),
      ...(ficha.dataInicio?.trim() ? { dataInicio: ficha.dataInicio.trim() } : {}),
    };
    await updateDoc(clienteRef, {
      fichasRescisao: [...fichas, entry],
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
    return entry;
  },

  async concluirFichaRescisao(clienteId: string, estagiarioId: string): Promise<boolean> {
    await assertPanelUser();
    const clienteRef = doc(db, 'clientes', clienteId);
    const snap = await getDoc(clienteRef);
    if (!snap.exists()) return false;
    const clienteData = snap.data() as Cliente;
    const now = new Date().toISOString();
    let changed = false;
    const fichasRescisao = (clienteData.fichasRescisao ?? []).map((item) => {
      if (item.estagiarioId !== estagiarioId || item.status !== 'pendente') return item;
      changed = true;
      return {
        ...item,
        status: 'concluida' as const,
        concluidaEm: now,
      };
    });
    if (!changed) return false;
    await updateDoc(clienteRef, {
      fichasRescisao,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
    return true;
  },

  async cancelarFichaRescisaoPendente(
    clienteId: string,
    estagiarioId: string
  ): Promise<boolean> {
    await assertPanelUser();
    const clienteRef = doc(db, 'clientes', clienteId);
    const snap = await getDoc(clienteRef);
    if (!snap.exists()) return false;
    const clienteData = snap.data() as Cliente;
    const current = clienteData.fichasRescisao ?? [];
    const fichasRescisao = current.filter(
      (item) => !(item.estagiarioId === estagiarioId && item.status === 'pendente')
    );
    if (fichasRescisao.length === current.length) return false;
    await updateDoc(clienteRef, {
      fichasRescisao,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
    return true;
  },

  async cancelReposicaoPendente(clienteId: string, reposicaoId: string): Promise<boolean> {
    const clienteRef = doc(db, 'clientes', clienteId);
    const snap = await getDoc(clienteRef);
    if (!snap.exists()) return false;
    const clienteData = snap.data() as Cliente;
    const pending = clienteData.reposicoesPendentes ?? [];
    const reposicoesPendentes = pending.filter((item) => item.id !== reposicaoId);
    if (reposicoesPendentes.length === pending.length) return false;
    await updateDoc(clienteRef, {
      reposicoesPendentes,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
    return true;
  },

  async toggleStatus(id: string, currentStatus: 'ativo' | 'em-andamento' | 'bloqueado' | 'inativo') {
    const docRef = doc(db, 'clientes', id);
    // Lógica de alternância: ativo -> em-andamento -> bloqueado -> inativo -> ativo
    const statusCycle: ('ativo' | 'em-andamento' | 'bloqueado' | 'inativo')[] = ['ativo', 'em-andamento', 'bloqueado', 'inativo'];
    const currentIndex = statusCycle.indexOf(currentStatus);
    const newStatus = statusCycle[(currentIndex + 1) % statusCycle.length];
    
    await updateDoc(docRef, {
      status: newStatus,
      updatedAt: new Date()
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);

    // Se o cliente foi inativado ou bloqueado, excluir mensalidades abertas
    if (newStatus === 'inativo' || newStatus === 'bloqueado') {
      try {
        await mensalidadesService.deleteMensalidadesAbertasByCliente(id);
      } catch (error) {
        console.error('Erro ao excluir mensalidades abertas:', error);
        // Não falhar a operação principal se houver erro na exclusão das mensalidades
      }
    }

    return newStatus;
  },

  async updateStatus(id: string, newStatus: 'ativo' | 'em-andamento' | 'bloqueado' | 'inativo', motivo?: string) {
    await assertPanelUser();
    const docRef = doc(db, 'clientes', id);
    const updateData: { status: string; updatedAt: Date; motivoStatus?: string } = {
      status: newStatus,
      updatedAt: new Date()
    };

    if (motivo) {
      updateData.motivoStatus = motivo;
    }

    await updateDoc(docRef, updateData);
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);

    // Se o cliente foi inativado ou bloqueado, excluir mensalidades abertas
    if (newStatus === 'inativo' || newStatus === 'bloqueado') {
      try {
        await mensalidadesService.deleteMensalidadesAbertasByCliente(id);
      } catch (error) {
        console.error('Erro ao excluir mensalidades abertas:', error);
        // Não falhar a operação principal se houver erro na exclusão das mensalidades
      }
    }

    return newStatus;
  },

  async delete(id: string) {
    await assertPanelUser();
    const docRef = doc(db, 'clientes', id);
    
    // Excluir mensalidades abertas antes de excluir o cliente
    try {
      await mensalidadesService.deleteMensalidadesAbertasByCliente(id);
    } catch (error) {
      console.error('Erro ao excluir mensalidades abertas:', error);
      // Não falhar a operação principal se houver erro na exclusão das mensalidades
    }
    
    await deleteDoc(docRef);
    removeFromSyncedCollection(FIRESTORE_CACHE_KEYS.clientes, [id]);
  }
};

export const vinculacoesService = {
  async getByEstagiarioId(estagiarioId: string) {
    const q = query(collection(db, 'vinculacoes'), where('estagiarioId', '==', estagiarioId));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) as VinculacaoEstagiario[];
  },
  async vincularEstagiario(
    clienteId: string,
    estagiarioId: string,
    dataVinculacaoOverride?: Date,
    options?: {
      contratoPdfDrivePath?: string;
      termosDireitosPdfDrivePath?: string;
      empresaFilialId?: string;
      /** @deprecated Public forms use Admin APIs; kept for call-site compatibility. */
      publicForm?: boolean;
    }
  ) {
    await assertPanelUser();
    const now = new Date();
    const dataVinculacao = dataVinculacaoOverride ?? now;
    try {
      let contratoPdfDrivePath = options?.contratoPdfDrivePath?.trim() || '';
      let termosDireitosPdfDrivePath =
        options?.termosDireitosPdfDrivePath?.trim() || '';
      let empresaFilialId = options?.empresaFilialId?.trim() || '';

      const estagiario = await estagiariosService.getById(estagiarioId);
      if (!contratoPdfDrivePath) {
        contratoPdfDrivePath = estagiario?.contratoPdfDrivePath?.trim() || '';
      }
      if (!termosDireitosPdfDrivePath) {
        termosDireitosPdfDrivePath =
          estagiario?.termosDireitosAceite?.pdfDrivePath?.trim() || '';
      }
      if (!empresaFilialId) {
        empresaFilialId = estagiario?.empresaFilialId?.trim() || '';
      }

      const docRef = await addDoc(collection(db, 'vinculacoes'), {
        clienteId,
        estagiarioId,
        dataVinculacao,
        status: 'ativo',
        ...(contratoPdfDrivePath ? { contratoPdfDrivePath } : {}),
        ...(termosDireitosPdfDrivePath
          ? { termosDireitosPdfDrivePath }
          : {}),
        createdAt: now,
        updatedAt: now
      });

      const clienteRef = doc(db, 'clientes', clienteId);
      await updateDoc(clienteRef, {
        estagiariosVinculados: arrayUnion(estagiarioId),
        updatedAt: now
      });
      invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
      invalidateCachePrefix(VINCULACOES_CACHE_PREFIX);

      await clientesService.resolveReposicaoPendente(
        clienteId,
        empresaFilialId
      );

      return docRef.id;
    } catch (error) {
      console.error('Erro ao vincular estagiário:', error);
      throw error;
    }
  },

  async setContractPath(
    estagiarioId: string,
    path: string,
    vinculacaoId?: string
  ): Promise<void> {
    await assertPanelUser();
    if (vinculacaoId) {
      await updateDoc(doc(db, 'vinculacoes', vinculacaoId), {
        contratoPdfDrivePath: path,
        updatedAt: new Date(),
      });
      return;
    }
    const q = query(collection(db, 'vinculacoes'), where('estagiarioId', '==', estagiarioId), where('status', '==', 'ativo'));
    const snapshot = await getDocs(q);
    await Promise.all(snapshot.docs.map((item) => updateDoc(item.ref, { contratoPdfDrivePath: path, updatedAt: new Date() })));
  },

  async setTermosDireitosPath(
    estagiarioId: string,
    path: string,
    vinculacaoId?: string
  ): Promise<void> {
    await assertPanelUser();
    if (vinculacaoId) {
      await updateDoc(doc(db, 'vinculacoes', vinculacaoId), {
        termosDireitosPdfDrivePath: path,
        updatedAt: new Date(),
      });
      return;
    }
    const q = query(
      collection(db, 'vinculacoes'),
      where('estagiarioId', '==', estagiarioId),
      where('status', '==', 'ativo')
    );
    const snapshot = await getDocs(q);
    await Promise.all(
      snapshot.docs.map((item) =>
        updateDoc(item.ref, { termosDireitosPdfDrivePath: path, updatedAt: new Date() })
      )
    );
  },

  async desvincularEstagiario(clienteId: string, estagiarioId: string) {
    await assertPanelUser();
    try {
      // Buscar a vinculação ativa
      const q = query(
        collection(db, 'vinculacoes'),
        where('clienteId', '==', clienteId),
        where('estagiarioId', '==', estagiarioId),
        where('status', '==', 'ativo')
      );
      const querySnapshot = await getDocs(q);
      
      if (!querySnapshot.empty) {
        const vinculacaoDoc = querySnapshot.docs[0];
        await updateDoc(doc(db, 'vinculacoes', vinculacaoDoc.id), {
          status: 'inativo',
          updatedAt: new Date()
        });
        invalidateCachePrefix(VINCULACOES_CACHE_PREFIX);
      }
      
      // Atualizar o cliente para remover o estagiário da lista
      const clienteRef = doc(db, 'clientes', clienteId);
      const cliente = await getDoc(clienteRef);
      if (cliente.exists()) {
        const clienteData = cliente.data() as Cliente;
        const estagiariosVinculados = (clienteData.estagiariosVinculados || []).filter(id => id !== estagiarioId);
        await updateDoc(clienteRef, {
          estagiariosVinculados,
          updatedAt: new Date()
        });
        invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
      }
    } catch (error) {
      console.error('Erro ao desvincular estagiário:', error);
      throw error;
    }
  },

  /**
   * Reabre o vínculo do mesmo estagiário após "Aguardando reposição",
   * reativando a última vinculação inativa (mesmos dados) e removendo a vaga pendente.
   */
  async revincularEstagiarioAposReposicao(
    clienteId: string,
    reposicao: ReposicaoPendente
  ): Promise<{ vinculacaoId: string; companyEntryDate: Date | null }> {
    await assertPanelUser();
    const estagiarioId = reposicao.estagiarioId?.trim();
    const reposicaoId = reposicao.id?.trim();
    if (!estagiarioId) {
      throw new Error('Reposição sem estagiário vinculado para religar.');
    }
    if (!reposicaoId) {
      throw new Error('Reposição pendente inválida.');
    }

    const clienteRef = doc(db, 'clientes', clienteId);
    const clienteSnap = await getDoc(clienteRef);
    if (!clienteSnap.exists()) {
      throw new Error('Cliente não encontrado.');
    }
    const clienteData = clienteSnap.data() as Cliente;
    const pending = clienteData.reposicoesPendentes ?? [];
    if (!pending.some((item) => item.id === reposicaoId)) {
      throw new Error('Reposição pendente não encontrada.');
    }

    const activeQ = query(
      collection(db, 'vinculacoes'),
      where('clienteId', '==', clienteId),
      where('estagiarioId', '==', estagiarioId),
      where('status', '==', 'ativo')
    );
    const activeSnap = await getDocs(activeQ);
    if (!activeSnap.empty) {
      throw new Error('Este estagiário já está vinculado a este cliente.');
    }

    const inactiveQ = query(
      collection(db, 'vinculacoes'),
      where('clienteId', '==', clienteId),
      where('estagiarioId', '==', estagiarioId),
      where('status', '==', 'inativo')
    );
    const inactiveSnap = await getDocs(inactiveQ);
    const now = new Date();
    let vinculacaoId = '';
    let companyEntryDate: Date | null = null;
    let reactivatedExisting = false;

    if (!inactiveSnap.empty) {
      const sorted = [...inactiveSnap.docs].sort((a, b) => {
        const aTime =
          parseFirestoreDate(a.data().updatedAt)?.getTime() ??
          parseFirestoreDate(a.data().dataVinculacao)?.getTime() ??
          0;
        const bTime =
          parseFirestoreDate(b.data().updatedAt)?.getTime() ??
          parseFirestoreDate(b.data().dataVinculacao)?.getTime() ??
          0;
        return bTime - aTime;
      });
      const latest = sorted[0];
      vinculacaoId = latest.id;
      companyEntryDate = parseFirestoreDate(latest.data().dataVinculacao);
      await updateDoc(doc(db, 'vinculacoes', vinculacaoId), {
        status: 'ativo',
        updatedAt: now,
      });
      reactivatedExisting = true;
    } else {
      const estagiario = await estagiariosService.getById(estagiarioId);
      const empresaFilialId =
        reposicao.filialId?.trim() || estagiario?.empresaFilialId?.trim() || '';
      const contratoPdfDrivePath = estagiario?.contratoPdfDrivePath?.trim() || '';
      const termosDireitosPdfDrivePath =
        estagiario?.termosDireitosAceite?.pdfDrivePath?.trim() || '';
      const dataVinculacao =
        parseFirestoreDate(estagiario?.estagioDataInicio) ?? now;
      companyEntryDate = dataVinculacao;
      const docRef = await addDoc(collection(db, 'vinculacoes'), {
        clienteId,
        estagiarioId,
        dataVinculacao,
        status: 'ativo',
        ...(contratoPdfDrivePath ? { contratoPdfDrivePath } : {}),
        ...(termosDireitosPdfDrivePath ? { termosDireitosPdfDrivePath } : {}),
        createdAt: now,
        updatedAt: now,
      });
      vinculacaoId = docRef.id;
      if (empresaFilialId && !estagiario?.empresaFilialId?.trim()) {
        await estagiariosService.update(estagiarioId, { empresaFilialId });
      }
    }

    const filialId = reposicao.filialId?.trim();
    if (filialId && reactivatedExisting) {
      const estagiario = await estagiariosService.getById(estagiarioId);
      if (estagiario && !estagiario.empresaFilialId?.trim()) {
        await estagiariosService.update(estagiarioId, { empresaFilialId: filialId });
      }
    }

    const rollbackVinculacao = async () => {
      try {
        if (reactivatedExisting) {
          await updateDoc(doc(db, 'vinculacoes', vinculacaoId), {
            status: 'inativo',
            updatedAt: new Date(),
          });
          invalidateCachePrefix(VINCULACOES_CACHE_PREFIX);
        } else {
          await deleteDoc(doc(db, 'vinculacoes', vinculacaoId));
        }
        invalidateCachePrefix(VINCULACOES_CACHE_PREFIX);
      } catch (rollbackError) {
        console.error('Falha ao reverter vinculação após erro no cliente:', rollbackError);
      }
    };

    // Releitura para não sobrescrever outras alterações em reposicoesPendentes.
    const freshClienteSnap = await getDoc(clienteRef);
    if (!freshClienteSnap.exists()) {
      await rollbackVinculacao();
      throw new Error('Cliente não encontrado.');
    }
    const freshPending =
      (freshClienteSnap.data() as Cliente).reposicoesPendentes ?? [];
    if (!freshPending.some((item) => item.id === reposicaoId)) {
      await rollbackVinculacao();
      throw new Error('Reposição pendente não encontrada.');
    }

    try {
      await updateDoc(clienteRef, {
        estagiariosVinculados: arrayUnion(estagiarioId),
        reposicoesPendentes: freshPending.filter((item) => item.id !== reposicaoId),
        updatedAt: now,
      });
    } catch (error) {
      await rollbackVinculacao();
      throw error;
    }
    invalidateCollection(FIRESTORE_CACHE_KEYS.clientes);
    invalidateCachePrefix(VINCULACOES_CACHE_PREFIX);

    return { vinculacaoId, companyEntryDate };
  },

  async getEstagiariosVinculados(clienteId: string): Promise<EstagiarioWithCompanyEntry[]> {
    await assertPanelUser();
    try {
      const querySnapshot = await getCachedOrFetch(
        `vinculacoes:cliente:${clienteId}:ativo`,
        async () => {
          const q = query(
            collection(db, 'vinculacoes'),
            where('clienteId', '==', clienteId),
            where('status', '==', 'ativo')
          );
          return getDocs(q);
        }
      );

      if (querySnapshot.empty) return [];

      const rows = querySnapshot.docs.map((docSnap) => {
        const row = docSnap.data();
        return {
          estagiarioId: String(row.estagiarioId ?? ''),
          dataVinculacao: row.dataVinculacao,
        };
      });
      const uniqueIds = [...new Set(rows.map((r) => r.estagiarioId).filter(Boolean))];
      const byId = new Map<string, Estagiario>();
      const cachedList = peekCachedCollection<Estagiario[]>(
        FIRESTORE_CACHE_KEYS.estagiarios
      );
      if (cachedList) {
        for (const est of cachedList) {
          if (est.id) byId.set(est.id, est);
        }
      }
      const missingIds = uniqueIds.filter((id) => !byId.has(id));
      if (missingIds.length > 0) {
        const fetched = await Promise.all(
          missingIds.map((id) => estagiariosService.getById(id))
        );
        for (const est of fetched) {
          if (est?.id) byId.set(est.id, est);
        }
      }

      const result: EstagiarioWithCompanyEntry[] = [];
      for (const row of rows) {
        const est = byId.get(row.estagiarioId);
        if (est) {
          result.push({
            ...est,
            companyEntryDate: parseFirestoreDate(row.dataVinculacao)
          });
        }
      }
      const cadastroMs = (e: Estagiario) =>
        parseFirestoreDate(e.createdAt)?.getTime() ?? 0;
      result.sort((a, b) => cadastroMs(b) - cadastroMs(a));
      return result;
    } catch (error) {
      console.error('Erro ao buscar estagiários vinculados:', error);
      throw error;
    }
  },

  async getClientesDoEstagiario(estagiarioId: string) {
    try {
      const querySnapshot = await getCachedOrFetch(
        `vinculacoes:estagiario:${estagiarioId}:ativo`,
        async () => {
          const q = query(
            collection(db, 'vinculacoes'),
            where('estagiarioId', '==', estagiarioId),
            where('status', '==', 'ativo')
          );
          return getDocs(q);
        }
      );
      
      const clienteIds = [
        ...new Set(
          querySnapshot.docs
            .map((docSnap) => String(docSnap.data().clienteId ?? ''))
            .filter(Boolean)
        ),
      ];
      
      if (clienteIds.length === 0) return [];

      const byId = new Map<string, Cliente>();
      const cachedList = peekCachedCollection<Cliente[]>(
        FIRESTORE_CACHE_KEYS.clientes
      );
      if (cachedList) {
        for (const cliente of cachedList) {
          if (cliente.id) byId.set(cliente.id, cliente);
        }
      }
      const missingIds = clienteIds.filter((id) => !byId.has(id));
      if (missingIds.length > 0) {
        const fetched = await Promise.all(
          missingIds.map((id) => clientesService.getById(id))
        );
        for (const cliente of fetched) {
          if (cliente?.id) byId.set(cliente.id, cliente);
        }
      }
      return clienteIds
        .map((id) => byId.get(id))
        .filter((c): c is Cliente => Boolean(c?.id));
    } catch (error) {
      console.error('Erro ao buscar clientes do estagiário:', error);
      throw error;
    }
  },

  async getVinculacoesAtivas(): Promise<
    Array<{ clienteId: string; estagiarioId: string }>
  > {
    await assertPanelUser();
    const rows = await getSyncedCollection(
      FIRESTORE_CACHE_KEYS.vinculacoesAtivas,
      vinculacoesAtivasSource
    );
    return rows.map((row) => ({
      clienteId: row.clienteId,
      estagiarioId: row.estagiarioId,
    }));
  },
};

function sanitizeEntrevistaWrite<T extends Partial<Entrevista>>(data: T): T {
  if (data.googleMapsLink === undefined) return data;
  const raw = String(data.googleMapsLink || '').trim();
  if (!raw) return { ...data, googleMapsLink: '' };
  const safe = safeHttpUrl(raw);
  if (!safe) {
    throw new Error('Link do Google Maps inválido. Use uma URL http(s).');
  }
  return { ...data, googleMapsLink: safe };
}

export const entrevistasService = {
  async add(entrevista: Omit<Entrevista, 'id' | 'createdAt' | 'updatedAt'>) {
    await assertPanelUser();
    const now = new Date();
    const payload = sanitizeEntrevistaWrite(entrevista);
    const docRef = await addDoc(collection(db, 'entrevistas'), {
      ...payload,
      createdAt: now,
      updatedAt: now,
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.entrevistas);
    invalidateCollection(FIRESTORE_CACHE_KEYS.entrevistasPublic);
    return docRef.id;
  },

  async getAll() {
    await assertPanelUser();
    return getSyncedCollection(FIRESTORE_CACHE_KEYS.entrevistas, entrevistasSource);
  },

  /**
   * Public marketing vacancies via Admin API (DTO only — no client Firestore read).
   */
  async getPublicVacancies(): Promise<Entrevista[]> {
    const PUBLIC_TTL_MS = 5 * 60_000;
    return getCachedCollection(
      FIRESTORE_CACHE_KEYS.entrevistasPublic,
      async () => {
        const res = await fetch('/api/public/vacancies');
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          vacancies?: Entrevista[];
          error?: string;
        };
        if (!res.ok || !body.ok || !Array.isArray(body.vacancies)) {
          throw new Error(body.error || 'Não foi possível carregar as vagas.');
        }
        return body.vacancies;
      },
      PUBLIC_TTL_MS
    );
  },

  async getById(id: string): Promise<Entrevista | null> {
    await assertPanelUser();
    const fromCache = findInCachedCollection<Entrevista>(
      FIRESTORE_CACHE_KEYS.entrevistas,
      id
    );
    if (fromCache) return fromCache;
    return gatedRead(`entrevistas/${id}`, async () => {
      const docRef = doc(db, 'entrevistas', id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Entrevista;
    });
  },

  async update(id: string, data: Partial<Entrevista>) {
    await assertPanelUser();
    const payload = sanitizeEntrevistaWrite(data);
    const docRef = doc(db, 'entrevistas', id);
    await updateDoc(docRef, {
      ...payload,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.entrevistas);
    invalidateCollection(FIRESTORE_CACHE_KEYS.entrevistasPublic);
  },

  async delete(id: string) {
    await assertPanelUser();
    const docRef = doc(db, 'entrevistas', id);
    await deleteDoc(docRef);
    removeFromSyncedCollection(FIRESTORE_CACHE_KEYS.entrevistas, [id]);
    invalidateCollection(FIRESTORE_CACHE_KEYS.entrevistasPublic);
  },
};

export const entrevistaCandidatosService = {
  async getByTelefone(telefone: string) {
    await assertPanelUser();
    const digits = telefone.replace(/\D/g, '');
    if (digits.length < 10) return [] as EntrevistaCandidato[];
    const variants = [digits, digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : `55${digits}`];
    const q = query(collection(db, 'entrevistaCandidatos'), where('telefone', 'in', variants));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) as EntrevistaCandidato[];
  },
  async add(
    candidato: Omit<EntrevistaCandidato, 'id' | 'createdAt' | 'updatedAt'>
  ) {
    await assertPanelUser();
    const now = new Date();
    const docRef = await addDoc(collection(db, 'entrevistaCandidatos'), {
      ...candidato,
      createdAt: now,
      updatedAt: now,
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.entrevistaCandidatos);
    return docRef.id;
  },

  async getAll() {
    await assertPanelUser();
    return getSyncedCollection(
      FIRESTORE_CACHE_KEYS.entrevistaCandidatos,
      entrevistaCandidatosSource
    );
  },

  async getByEntrevistaId(entrevistaId: string) {
    await assertPanelUser();
    const cached = peekCachedCollection<EntrevistaCandidato[]>(
      FIRESTORE_CACHE_KEYS.entrevistaCandidatos
    );
    if (cached) {
      return cached.filter((candidato) => candidato.entrevistaId === entrevistaId);
    }
    const q = query(
      collection(db, 'entrevistaCandidatos'),
      where('entrevistaId', '==', entrevistaId)
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as EntrevistaCandidato[];
  },

  async update(id: string, data: Partial<EntrevistaCandidato>) {
    await assertPanelUser();
    const docRef = doc(db, 'entrevistaCandidatos', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.entrevistaCandidatos);
  },

  async delete(id: string) {
    await assertPanelUser();
    const docRef = doc(db, 'entrevistaCandidatos', id);
    await deleteDoc(docRef);
    removeFromSyncedCollection(FIRESTORE_CACHE_KEYS.entrevistaCandidatos, [id]);
  },

  async getByEstagiarioId(estagiarioId: string) {
    const q = query(
      collection(db, 'entrevistaCandidatos'),
      where('estagiarioId', '==', estagiarioId)
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as EntrevistaCandidato[];
  },
};

export function normalizeContratoPhone(value: string | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('55')) {
    return digits.slice(-11);
  }
  return digits;
}

function estagiarioRecordHasContratoPreenchido(
  estagiario: Estagiario | null | undefined
): boolean {
  if (!estagiario) return false;
  return Boolean(
    estagiario.contratoPdfDrivePath?.trim() ||
      (estagiario.cpf?.trim() && estagiario.estagioDataInicio?.trim())
  );
}

export const clienteContratoLinksService = {
  async add(
    link: Omit<ClienteContratoLink, 'id' | 'createdAt' | 'updatedAt'>
  ) {
    await assertPanelUser();
    const now = new Date();
    const payload = Object.fromEntries(
      Object.entries({ ...link, createdAt: now, updatedAt: now }).filter(
        ([, value]) => value !== undefined
      )
    );
    const docRef = await addDoc(collection(db, 'clienteContratoLinks'), payload);
    invalidateCollection(FIRESTORE_CACHE_KEYS.clienteContratoLinks);
    return docRef.id;
  },

  async getAll() {
    await assertPanelUser();
    return getSyncedCollection(
      FIRESTORE_CACHE_KEYS.clienteContratoLinks,
      clienteContratoLinksSource
    );
  },

  async getByClienteId(clienteId: string) {
    await assertPanelUser();
    const cached = peekCachedCollection<ClienteContratoLink[]>(
      FIRESTORE_CACHE_KEYS.clienteContratoLinks
    );
    if (cached) {
      return cached.filter((link) => link.clienteId === clienteId);
    }
    const q = query(
      collection(db, 'clienteContratoLinks'),
      where('clienteId', '==', clienteId)
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as ClienteContratoLink[];
  },

  async findByClienteAndEstagiario(clienteId: string, estagiarioId: string) {
    await assertPanelUser();
    const q = query(
      collection(db, 'clienteContratoLinks'),
      where('clienteId', '==', clienteId),
      where('estagiarioId', '==', estagiarioId)
    );
    const querySnapshot = await getDocs(q);
    if (querySnapshot.empty) return null;
    const docSnap = querySnapshot.docs[0];
    return {
      id: docSnap.id,
      ...docSnap.data(),
    } as ClienteContratoLink;
  },

  async findByClienteAndTelefone(clienteId: string, telefone: string) {
    const phone = normalizeContratoPhone(telefone);
    if (!phone) return [] as ClienteContratoLink[];
    const links = await this.getByClienteId(clienteId);
    return links.filter(
      (link) => normalizeContratoPhone(link.telefone) === phone
    );
  },

  async update(id: string, data: Partial<ClienteContratoLink>) {
    await assertPanelUser();
    const docRef = doc(db, 'clienteContratoLinks', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date(),
    });
    invalidateCollection(FIRESTORE_CACHE_KEYS.clienteContratoLinks);
  },

  async delete(id: string) {
    await assertPanelUser();
    const docRef = doc(db, 'clienteContratoLinks', id);
    await deleteDoc(docRef);
    removeFromSyncedCollection(FIRESTORE_CACHE_KEYS.clienteContratoLinks, [id]);
  },

  async deleteByEstagiarioAndCliente(clienteId: string, estagiarioId: string) {
    await assertPanelUser();
    const q = query(
      collection(db, 'clienteContratoLinks'),
      where('clienteId', '==', clienteId),
      where('estagiarioId', '==', estagiarioId)
    );
    const querySnapshot = await getDocs(q);
    await Promise.all(querySnapshot.docs.map((docSnap) => deleteDoc(docSnap.ref)));
    removeFromSyncedCollection(
      FIRESTORE_CACHE_KEYS.clienteContratoLinks,
      querySnapshot.docs.map((docSnap) => docSnap.id)
    );
  },

  async markContratoPreenchido(estagiarioId: string, clienteId: string) {
    await assertPanelUser();
    const q = query(
      collection(db, 'clienteContratoLinks'),
      where('estagiarioId', '==', estagiarioId),
      where('clienteId', '==', clienteId)
    );
    const querySnapshot = await getDocs(q);
    const now = new Date();
    await Promise.all(
      querySnapshot.docs.map((docSnap) =>
        updateDoc(docSnap.ref, { status: 'contrato_preenchido', updatedAt: now })
      )
    );
    invalidateCollection(FIRESTORE_CACHE_KEYS.clienteContratoLinks);
  },
};

export async function syncContratoPreenchidoStatus(
  estagiarioId: string,
  clienteId: string
) {
  const candidatos = await entrevistaCandidatosService.getByEstagiarioId(estagiarioId);
  await Promise.all(
    candidatos.map((candidato) =>
      candidato.id
        ? entrevistaCandidatosService.update(candidato.id, {
            status: 'contrato_preenchido',
          })
        : Promise.resolve()
    )
  );
  await clienteContratoLinksService.markContratoPreenchido(estagiarioId, clienteId);
  const estagiario = await estagiariosService.getById(estagiarioId);
  const phone = normalizeContratoPhone(estagiario?.telefone1);
  if (!phone) return;
  const siblings = await clienteContratoLinksService.findByClienteAndTelefone(
    clienteId,
    phone
  );
  await Promise.all(
    siblings.map(async (link) => {
      if (!link.id) return;
      if (link.estagiarioId === estagiarioId) {
        if (link.status !== 'contrato_preenchido') {
          await clienteContratoLinksService.update(link.id, {
            status: 'contrato_preenchido',
          });
        }
        return;
      }
      const siblingEstagiario = await estagiariosService.getById(link.estagiarioId);
      if (estagiarioRecordHasContratoPreenchido(siblingEstagiario)) {
        await clienteContratoLinksService.update(link.id, {
          status: 'contrato_preenchido',
        });
        return;
      }
      await clienteContratoLinksService.delete(link.id);
    })
  );
}

export async function cancelContratoLinkTracking(
  clienteId: string,
  estagiarioId: string
) {
  await clienteContratoLinksService.deleteByEstagiarioAndCliente(
    clienteId,
    estagiarioId
  );
  const candidatos = await entrevistaCandidatosService.getByEstagiarioId(estagiarioId);
  await Promise.all(
    candidatos
      .filter(
        (candidato) =>
          candidato.status === 'contrato_pendente' ||
          candidato.status === 'contrato_preenchido'
      )
      .map((candidato) =>
        candidato.id
          ? entrevistaCandidatosService.update(candidato.id, {
              status: 'selecionado',
            })
          : Promise.resolve()
      )
  );
  const estagiario = await estagiariosService.getById(estagiarioId);
  const hasContract = Boolean(
    estagiario?.contratoPdfDrivePath?.trim() ||
      (estagiario?.cpf?.trim() && estagiario?.estagioDataInicio?.trim())
  );
  if (!hasContract) {
    await vinculacoesService.desvincularEstagiario(clienteId, estagiarioId);
  }
}
