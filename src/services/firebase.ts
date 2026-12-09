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
  orderBy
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
import { Estagiario, EstagiarioWithCompanyEntry, Grupo, Cliente, Entrevista, EntrevistaCandidato, ClienteContratoLink, FichaRescisaoCopia, ReposicaoPendente, VinculacaoEstagiario } from '../types/firebase';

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

export const estagiariosService = {
  async getByCpf(cpf: string): Promise<Estagiario[]> {
    const digits = cpf.replace(/\D/g, '');
    if (digits.length !== 11) return [];
    const masked = digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    const q = query(collection(db, 'estagiarios'), where('cpf', 'in', [digits, masked]));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) as Estagiario[];
  },
  async add(estagiario: Omit<Estagiario, 'id' | 'createdAt' | 'updatedAt'>) {
    console.log('Tentando adicionar estagiário:', estagiario);
    const now = new Date();
    try {
      const docRef = await addDoc(collection(db, 'estagiarios'), {
        ...estagiario,
        createdAt: now,
        updatedAt: now
      });
      console.log('Estagiário adicionado com sucesso, ID:', docRef.id);
      return docRef.id;
    } catch (error) {
      console.error('Erro ao adicionar estagiário:', error);
      throw error;
    }
  },

  async getAll() {
    const querySnapshot = await getDocs(collection(db, 'estagiarios'));
    return querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Estagiario[];
  },

  async getByFilters(filters: {
    nome?: string;
    cidade?: string;
    bairro?: string;
    curso?: string;
    escolaridade?: string;
  }) {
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
    const docRef = doc(db, 'estagiarios', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date()
    });
  },

  async getById(id: string): Promise<Estagiario | null> {
    const docRef = doc(db, 'estagiarios', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as Estagiario;
  },

  async getByAuthUid(authUid: string): Promise<Estagiario | null> {
    if (!authUid.trim()) return null;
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
    return newStatus;
  },

  async delete(id: string) {
    const docRef = doc(db, 'estagiarios', id);
    await deleteDoc(docRef);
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
      await signOut(auth);
    } catch (error) {
      console.error('Erro no logout:', error);
      throw error;
    }
  },

  onAuthStateChanged(callback: (user: FirebaseUser | null) => void) {
    return onAuthStateChanged(auth, callback);
  },

  getCurrentUser() {
    return auth.currentUser;
  }
};

export const gruposService = {
  async getAll() {
    const querySnapshot = await getDocs(collection(db, 'grupos'));
    return querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Grupo[];
  },

  async add(grupo: Omit<Grupo, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date();
    try {
      const docRef = await addDoc(collection(db, 'grupos'), {
        ...grupo,
        createdAt: now,
        updatedAt: now
      });
      return docRef.id;
    } catch (error) {
      console.error('Erro ao adicionar grupo:', error);
      throw error;
    }
  },

  async update(id: string, data: Partial<Grupo>) {
    const docRef = doc(db, 'grupos', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date()
    });
  },

  async delete(id: string) {
    const docRef = doc(db, 'grupos', id);
    await deleteDoc(docRef);
  }
};

export const clientesService = {
  async add(cliente: Omit<Cliente, 'id' | 'createdAt' | 'updatedAt'>) {
    console.log('Tentando adicionar cliente:', cliente);
    const now = new Date();
    try {
      const docRef = await addDoc(collection(db, 'clientes'), {
        ...cliente,
        createdAt: now,
        updatedAt: now
      });
      console.log('Cliente adicionado com sucesso, ID:', docRef.id);
      return docRef.id;
    } catch (error) {
      console.error('Erro ao adicionar cliente:', error);
      throw error;
    }
  },

  async getAll() {
    const querySnapshot = await getDocs(collection(db, 'clientes'));
    return querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Cliente[];
  },

  async getById(id: string): Promise<Cliente | null> {
    const docRef = doc(db, 'clientes', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as Cliente;
  },

  async getByFilters(filters: {
    razaoSocial?: string;
    nomeFantasia?: string;
    cidade?: string;
    bairro?: string;
    status?: string;
  }) {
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
    const docRef = doc(db, 'clientes', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date()
    });
  },

  async addReposicaoPendente(
    clienteId: string,
    reposicao: Omit<ReposicaoPendente, 'id'>
  ): Promise<ReposicaoPendente> {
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
    return true;
  },

  async registrarFichaRescisaoCopiada(
    clienteId: string,
    ficha: Omit<FichaRescisaoCopia, 'id' | 'status' | 'copiadoEm' | 'concluidaEm'>
  ): Promise<FichaRescisaoCopia> {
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
    return entry;
  },

  async concluirFichaRescisao(clienteId: string, estagiarioId: string): Promise<boolean> {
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
    return true;
  },

  async cancelarFichaRescisaoPendente(
    clienteId: string,
    estagiarioId: string
  ): Promise<boolean> {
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
    const docRef = doc(db, 'clientes', id);
    const updateData: { status: string; updatedAt: Date; motivoStatus?: string } = {
      status: newStatus,
      updatedAt: new Date()
    };

    if (motivo) {
      updateData.motivoStatus = motivo;
    }

    await updateDoc(docRef, updateData);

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
    const docRef = doc(db, 'clientes', id);
    
    // Excluir mensalidades abertas antes de excluir o cliente
    try {
      await mensalidadesService.deleteMensalidadesAbertasByCliente(id);
    } catch (error) {
      console.error('Erro ao excluir mensalidades abertas:', error);
      // Não falhar a operação principal se houver erro na exclusão das mensalidades
    }
    
    await deleteDoc(docRef);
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
    dataVinculacaoOverride?: Date
  ) {
    const now = new Date();
    const dataVinculacao = dataVinculacaoOverride ?? now;
    try {
      const estagiario = await estagiariosService.getById(estagiarioId);
      const docRef = await addDoc(collection(db, 'vinculacoes'), {
        clienteId,
        estagiarioId,
        dataVinculacao,
        status: 'ativo',
        ...(estagiario?.contratoPdfDrivePath ? { contratoPdfDrivePath: estagiario.contratoPdfDrivePath } : {}),
        ...(estagiario?.termosDireitosAceite?.pdfDrivePath
          ? { termosDireitosPdfDrivePath: estagiario.termosDireitosAceite.pdfDrivePath }
          : {}),
        createdAt: now,
        updatedAt: now
      });
      
      // Atualizar o cliente para incluir o estagiário na lista
      const clienteRef = doc(db, 'clientes', clienteId);
      const cliente = await getDoc(clienteRef);
      if (cliente.exists()) {
        const clienteData = cliente.data() as Cliente;
        const estagiariosVinculados = clienteData.estagiariosVinculados || [];
        if (!estagiariosVinculados.includes(estagiarioId)) {
          estagiariosVinculados.push(estagiarioId);
          await updateDoc(clienteRef, {
            estagiariosVinculados,
            updatedAt: now
          });
        }
      }

      await clientesService.resolveReposicaoPendente(
        clienteId,
        estagiario?.empresaFilialId?.trim()
      );
      
      return docRef.id;
    } catch (error) {
      console.error('Erro ao vincular estagiário:', error);
      throw error;
    }
  },

  async setContractPath(estagiarioId: string, path: string): Promise<void> {
    const q = query(collection(db, 'vinculacoes'), where('estagiarioId', '==', estagiarioId), where('status', '==', 'ativo'));
    const snapshot = await getDocs(q);
    await Promise.all(snapshot.docs.map((item) => updateDoc(item.ref, { contratoPdfDrivePath: path, updatedAt: new Date() })));
  },

  async setTermosDireitosPath(estagiarioId: string, path: string): Promise<void> {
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
      }
    } catch (error) {
      console.error('Erro ao desvincular estagiário:', error);
      throw error;
    }
  },

  async getEstagiariosVinculados(clienteId: string): Promise<EstagiarioWithCompanyEntry[]> {
    try {
      const q = query(
        collection(db, 'vinculacoes'),
        where('clienteId', '==', clienteId),
        where('status', '==', 'ativo')
      );
      const querySnapshot = await getDocs(q);

      if (querySnapshot.empty) return [];

      const estagiarios = await estagiariosService.getAll();
      const byId = new Map(estagiarios.map((e) => [e.id!, e]));

      const result: EstagiarioWithCompanyEntry[] = [];
      for (const docSnap of querySnapshot.docs) {
        const row = docSnap.data();
        const estId = row.estagiarioId as string;
        const est = byId.get(estId);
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
      const q = query(
        collection(db, 'vinculacoes'),
        where('estagiarioId', '==', estagiarioId),
        where('status', '==', 'ativo')
      );
      const querySnapshot = await getDocs(q);
      
      const clienteIds = querySnapshot.docs.map(doc => doc.data().clienteId);
      
      if (clienteIds.length === 0) return [];
      
      // Buscar os dados dos clientes
      const clientes = await clientesService.getAll();
      return clientes.filter(cliente => clienteIds.includes(cliente.id!));
    } catch (error) {
      console.error('Erro ao buscar clientes do estagiário:', error);
      throw error;
    }
  },

  async getVinculacoesAtivas(): Promise<
    Array<{ clienteId: string; estagiarioId: string }>
  > {
    const q = query(
      collection(db, 'vinculacoes'),
      where('status', '==', 'ativo')
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        clienteId: String(data.clienteId ?? ''),
        estagiarioId: String(data.estagiarioId ?? ''),
      };
    });
  },
};

export const entrevistasService = {
  async add(entrevista: Omit<Entrevista, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date();
    const docRef = await addDoc(collection(db, 'entrevistas'), {
      ...entrevista,
      createdAt: now,
      updatedAt: now,
    });
    return docRef.id;
  },

  async getAll() {
    const querySnapshot = await getDocs(collection(db, 'entrevistas'));
    return querySnapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Entrevista[];
  },

  async getById(id: string): Promise<Entrevista | null> {
    const docRef = doc(db, 'entrevistas', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as Entrevista;
  },

  async update(id: string, data: Partial<Entrevista>) {
    const docRef = doc(db, 'entrevistas', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date(),
    });
  },

  async delete(id: string) {
    const docRef = doc(db, 'entrevistas', id);
    await deleteDoc(docRef);
  },
};

export const entrevistaCandidatosService = {
  async getByTelefone(telefone: string) {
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
    const now = new Date();
    const docRef = await addDoc(collection(db, 'entrevistaCandidatos'), {
      ...candidato,
      createdAt: now,
      updatedAt: now,
    });
    return docRef.id;
  },

  async getByEntrevistaId(entrevistaId: string) {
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
    const docRef = doc(db, 'entrevistaCandidatos', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date(),
    });
  },

  async delete(id: string) {
    const docRef = doc(db, 'entrevistaCandidatos', id);
    await deleteDoc(docRef);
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
    const now = new Date();
    const payload = Object.fromEntries(
      Object.entries({ ...link, createdAt: now, updatedAt: now }).filter(
        ([, value]) => value !== undefined
      )
    );
    const docRef = await addDoc(collection(db, 'clienteContratoLinks'), payload);
    return docRef.id;
  },

  async getAll() {
    const querySnapshot = await getDocs(collection(db, 'clienteContratoLinks'));
    return querySnapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as ClienteContratoLink[];
  },

  async getByClienteId(clienteId: string) {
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
    const docRef = doc(db, 'clienteContratoLinks', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date(),
    });
  },

  async delete(id: string) {
    const docRef = doc(db, 'clienteContratoLinks', id);
    await deleteDoc(docRef);
  },

  async deleteByEstagiarioAndCliente(clienteId: string, estagiarioId: string) {
    const q = query(
      collection(db, 'clienteContratoLinks'),
      where('clienteId', '==', clienteId),
      where('estagiarioId', '==', estagiarioId)
    );
    const querySnapshot = await getDocs(q);
    await Promise.all(querySnapshot.docs.map((docSnap) => deleteDoc(docSnap.ref)));
  },

  async markContratoPreenchido(estagiarioId: string, clienteId: string) {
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
