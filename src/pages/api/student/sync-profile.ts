import type { NextApiRequest, NextApiResponse } from 'next';
import { createHash } from 'crypto';
import { isStudentAccountEmail, normalizeCpf } from '../../../lib/studentAuth';
import {
  createFirestoreDocument,
  getFirestoreDocument,
  lookupIdTokenUser,
  patchFirestoreData,
  queryFirestoreDocuments,
} from '../../../server/firebaseAdmin';

const STUDENT_AUTH_DOMAIN = 'alunos.df-estagios.invalid';
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 40;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = { ok: true };
type Err = { error: string };

/** Fields the student may send from the browser. */
const CLIENT_KEYS = new Set([
  'nome',
  'nomeSocial',
  'sexo',
  'telefone1',
  'telefone2',
  'dataNascimento',
  'email',
  'rg',
  'orgaoEmissor',
  'uf',
  'cidade',
  'bairro',
  'cep',
  'endereco',
  'complemento',
  'grauInstrucao',
  'anoEscolar',
  'curso',
  'periodoCurso',
  'matricula',
  'horarioDisponivel',
  'horarioEstudo',
  'ingles',
  'frances',
  'espanhol',
  'informatica',
  'aperfeicoamento',
  'outrosCursos',
  'experiencias',
  'curriculoStoragePath',
  'curriculoNome',
]);

/** Fields copied only from existing server-side CPF matches (never from client). */
const SERVER_MERGE_KEYS = new Set([
  'contratoPdfDrivePath',
  'termosDireitosAceite',
  'estagioDataInicio',
  'estagioValorBolsa',
  'estagioFuncao',
  'estagioHorarioEntrada',
  'estagioHorarioSaida',
  'instituicaoEnsinoNome',
  'instituicaoEnsinoCnpj',
  'instituicaoCep',
  'instituicaoEndereco',
  'instituicaoTelefone',
  'instituicaoReitor',
  'respLegalNome',
  'respLegalCpf',
  'respLegalTelefone',
  'empresaFilialId',
  'oneYearContractCompanyNotifiedAt',
  'motivoInativacao',
]);

function clientIp(req: NextApiRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function consumeRateLimit(key: string): boolean {
  const now = Date.now();
  const current = rateByIp.get(key);
  if (!current || current.resetAt <= now) {
    rateByIp.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (current.count >= MAX_REQUESTS_PER_IP) return false;
  current.count += 1;
  return true;
}

function readBearer(req: NextApiRequest): string {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function expectedStudentEmail(cpfDigits: string): string {
  const hash = createHash('sha256').update(cpfDigits).digest('hex');
  return `${hash}@${STUDENT_AUTH_DOMAIN}`;
}

function pickKeys(
  input: Record<string, unknown>,
  allowed: Set<string>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.has(key) || value === undefined) continue;
    out[key] = value;
  }
  return out;
}

function profileUpdatedTime(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(String(value)).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Ok | Err>
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!consumeRateLimit(clientIp(req))) {
    res.status(429).json({ error: 'Muitas tentativas. Tente novamente mais tarde.' });
    return;
  }

  const idToken = readBearer(req);
  if (!idToken) {
    res.status(401).json({ error: 'Não autenticado.' });
    return;
  }

  let user: { email: string; localId: string } | null;
  try {
    user = await lookupIdTokenUser(idToken);
  } catch {
    res.status(503).json({ error: 'Serviço de autenticação indisponível.' });
    return;
  }
  if (!user || !isStudentAccountEmail(user.email)) {
    res.status(403).json({ error: 'Acesso restrito a estudantes.' });
    return;
  }

  const body = (req.body || {}) as {
    cpf?: string;
    profile?: Record<string, unknown>;
  };
  const cpfDigits = normalizeCpf(typeof body.cpf === 'string' ? body.cpf : '');
  if (cpfDigits.length !== 11) {
    res.status(400).json({ error: 'CPF inválido.' });
    return;
  }
  if (
    user.email.trim().toLowerCase() !==
    expectedStudentEmail(cpfDigits).toLowerCase()
  ) {
    res.status(403).json({ error: 'CPF não corresponde à conta autenticada.' });
    return;
  }

  const clientProfile = pickKeys(
    body.profile && typeof body.profile === 'object' ? body.profile : {},
    CLIENT_KEYS
  );
  if (!String(clientProfile.nome || '').trim()) {
    res.status(400).json({ error: 'Dados do perfil incompletos.' });
    return;
  }
  const curriculoPath =
    typeof clientProfile.curriculoStoragePath === 'string'
      ? clientProfile.curriculoStoragePath.trim()
      : '';
  if (curriculoPath) {
    const expectedPrefix = `curriculos/${user.localId}/`;
    if (
      curriculoPath.includes('..') ||
      !curriculoPath.startsWith(expectedPrefix)
    ) {
      res.status(400).json({ error: 'Caminho de currículo inválido.' });
      return;
    }
    clientProfile.curriculoStoragePath = curriculoPath;
  }

  try {
    const now = new Date();
    const existing = await getFirestoreDocument('estagiarios', user.localId);

    // Merge protected fields only from CPF matches already on the server
    // (panel-created rows), never from the request body.
    const masked = cpfDigits.replace(
      /^(\d{3})(\d{3})(\d{3})(\d{2})$/,
      '$1.$2.$3-$4'
    );
    const [digitsHits, maskedHits] = await Promise.all([
      queryFirestoreDocuments('estagiarios', 'cpf', 'EQUAL', cpfDigits, 10),
      queryFirestoreDocuments('estagiarios', 'cpf', 'EQUAL', masked, 10),
    ]);
    const matches = [...digitsHits, ...maskedHits]
      .filter((row) => {
        if (!row.id || row.id === user.localId) return false;
        const authUid = typeof row.authUid === 'string' ? row.authUid.trim() : '';
        return !authUid || authUid === user.localId;
      })
      .sort(
        (a, b) => profileUpdatedTime(b.updatedAt) - profileUpdatedTime(a.updatedAt)
      );
    const serverMerge = matches[0]
      ? pickKeys(matches[0], SERVER_MERGE_KEYS)
      : {};

    const payload: Record<string, unknown> = {
      ...serverMerge,
      ...clientProfile,
      cpf: cpfDigits,
      authUid: user.localId,
      status: 'ativo',
      updatedAt: now,
      ...(existing?.createdAt ? {} : { createdAt: now }),
    };

    // Never let client overwrite contract paths already stored on own uid doc.
    if (existing) {
      const existingAuth =
        typeof existing.authUid === 'string' ? existing.authUid.trim() : '';
      if (existingAuth && existingAuth !== user.localId) {
        res.status(403).json({ error: 'Cadastro protegido.' });
        return;
      }
      for (const key of SERVER_MERGE_KEYS) {
        if (existing[key] !== undefined && existing[key] !== null && existing[key] !== '') {
          payload[key] = existing[key];
        }
      }
      await patchFirestoreData('estagiarios', user.localId, payload);
    } else {
      await createFirestoreDocument('estagiarios', payload, user.localId);
    }

    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('student sync-profile failed:', error);
    res.status(503).json({ error: 'Não foi possível salvar o cadastro.' });
  }
}
