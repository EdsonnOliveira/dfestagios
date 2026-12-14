import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  setPersistence,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from '../lib/firebase';
import { studentAuthEmail } from '../lib/studentAuth';
import type { Estagiario } from '../types/firebase';

async function syncProfileViaApi(
  cpf: string,
  profile: Record<string, unknown>
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Não autenticado.');
  const idToken = await user.getIdToken();
  const res = await fetch('/api/student/sync-profile', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ cpf, profile }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || 'Não foi possível salvar o cadastro.');
  }
}

type StudentProfile = Omit<
  Estagiario,
  'id' | 'createdAt' | 'updatedAt' | 'authUid' | 'curriculoStoragePath' | 'curriculoNome'
>;

function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  ) as T;
}

function profileUpdatedTime(
  value: Date | { toDate?: () => Date } | string | number | undefined
): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object') {
    try {
      const parsed = value.toDate ? value.toDate().getTime() : 0;
      return Number.isNaN(parsed) ? 0 : parsed;
    } catch {
      return 0;
    }
  }
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

async function createOrRecoverAuth(
  email: string,
  password: string
): Promise<{ credential: Awaited<ReturnType<typeof createUserWithEmailAndPassword>>; isNewUser: boolean }> {
  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    return { credential, isNewUser: true };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String(error.code)
        : '';
    if (code !== 'auth/email-already-in-use') throw error;
    const credential = await signInWithEmailAndPassword(auth, email, password);
    return { credential, isNewUser: false };
  }
}

async function findProfilesByCpf(
  cpf: string,
  options?: { linkAuthUid?: boolean }
): Promise<{ fields: Partial<Estagiario>; matches: Estagiario[] }> {
  const user = auth.currentUser;
  if (!user) return { fields: {}, matches: [] };
  const idToken = await user.getIdToken();
  const res = await fetch('/api/student-profile-by-cpf', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      cpf,
      ...(options?.linkAuthUid ? { linkAuthUid: true } : {}),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    matches?: Estagiario[];
    error?: string;
  };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || 'Não foi possível consultar o CPF.');
  }
  const matches = Array.isArray(body.matches) ? body.matches : [];
  if (matches.length === 0) return { fields: {}, matches: [] };
  const latest = [...matches].sort(
    (a, b) => profileUpdatedTime(b.updatedAt) - profileUpdatedTime(a.updatedAt)
  )[0];
  const { id, ...fields } = latest;
  void id;
  return { fields, matches };
}

export async function registerStudent(
  profile: StudentProfile,
  password: string,
  resume: File | null
): Promise<void> {
  const email = await studentAuthEmail(profile.cpf ?? '');
  const { credential, isNewUser } = await createOrRecoverAuth(email, password);
  const uid = credential.user.uid;
  const extension = resume?.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'docx';
  const storagePath = resume ? `curriculos/${uid}/curriculo.${extension}` : null;
  const fileRef = storagePath ? ref(storage, storagePath) : null;
  let uploaded = false;

  try {
    if (resume && fileRef) {
      await uploadBytes(fileRef, resume, {
        contentType:
          resume.type ||
          (extension === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
      });
      uploaded = true;
    }
    const { fields: existing } = await findProfilesByCpf(profile.cpf ?? '', {
      linkAuthUid: true,
    });
    await syncProfileViaApi(
      profile.cpf ?? '',
      withoutUndefined({
        ...existing,
        ...profile,
        ...(storagePath && resume
          ? { curriculoStoragePath: storagePath, curriculoNome: resume.name }
          : {}),
      }) as Record<string, unknown>
    );
  } catch (error) {
    if (uploaded && fileRef) await deleteObject(fileRef).catch(() => undefined);
    if (isNewUser) await deleteUser(credential.user).catch(() => undefined);
    throw error;
  }
}

async function linkStudentProfileIfNeeded(cpf: string, uid: string): Promise<void> {
  const ownSnap = await getDoc(doc(db, 'estagiarios', uid));
  if (ownSnap.exists()) return;
  const { fields, matches } = await findProfilesByCpf(cpf, { linkAuthUid: true });
  if (matches.length === 0) return;
  await syncProfileViaApi(
    cpf,
    withoutUndefined({
      ...fields,
    }) as Record<string, unknown>
  );
}

export async function signInStudent(
  cpf: string,
  password: string,
  remember = false
): Promise<void> {
  const email = await studentAuthEmail(cpf);
  await setPersistence(
    auth,
    remember ? browserLocalPersistence : browserSessionPersistence
  );
  const credential = await signInWithEmailAndPassword(auth, email, password);
  await linkStudentProfileIfNeeded(cpf, credential.user.uid).catch(() => undefined);
}

export type StudentProfileUpdate = {
  nome: string;
  email: string;
  telefone1: string;
  cep?: string;
  endereco: string;
  complemento?: string;
  bairro: string;
  cidade: string;
  uf: string;
  grauInstrucao: string;
  curso?: string;
};

export async function updateStudentProfile(
  uid: string,
  data: StudentProfileUpdate,
  resume: File | null
): Promise<{ curriculoStoragePath?: string; curriculoNome?: string }> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid) {
    throw new Error('Não autorizado a atualizar este perfil.');
  }

  const profileRef = doc(db, 'estagiarios', uid);
  const profileSnap = await getDoc(profileRef);
  if (!profileSnap.exists()) {
    throw new Error('Cadastro não encontrado.');
  }
  const profileAuthUid = String(
    (profileSnap.data() as { authUid?: string }).authUid ?? ''
  );
  if (uid !== currentUid && profileAuthUid !== currentUid) {
    throw new Error('Não autorizado a atualizar este perfil.');
  }

  const payload: Partial<Estagiario> = {
    nome: data.nome.trim(),
    email: data.email.trim(),
    telefone1: data.telefone1.replace(/\D/g, ''),
    cep: data.cep?.replace(/\D/g, '') || '',
    endereco: data.endereco.trim(),
    complemento: data.complemento?.trim() || '',
    bairro: data.bairro.trim(),
    cidade: data.cidade.trim(),
    uf: data.uf.trim().toUpperCase(),
    grauInstrucao: data.grauInstrucao.trim(),
    curso: data.curso?.trim() || '',
  };

  if (resume) {
    const extension = resume.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'docx';
    const storagePath = `curriculos/${currentUid}/curriculo.${extension}`;
    const fileRef = ref(storage, storagePath);
    await uploadBytes(fileRef, resume, {
      contentType:
        resume.type ||
        (extension === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    });
    payload.curriculoStoragePath = storagePath;
    payload.curriculoNome = resume.name;
  }

  await updateDoc(profileRef, {
    ...payload,
    updatedAt: new Date(),
  });

  return {
    curriculoStoragePath: payload.curriculoStoragePath,
    curriculoNome: payload.curriculoNome,
  };
}
