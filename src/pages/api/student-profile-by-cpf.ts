import type { NextApiRequest, NextApiResponse } from 'next';
import { createHash } from 'crypto';
import {
  FIREBASE_PROJECT_ID,
  firestoreString,
  getGoogleAccessToken,
  getServiceAccount,
  lookupIdTokenUser,
  patchFirestoreDocument,
} from '../../server/firebaseAdmin';
import { isStudentAccountEmail, normalizeCpf } from '../../lib/studentAuth';

const STUDENT_AUTH_DOMAIN = 'alunos.df-estagios.invalid';
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 30;

const MATCH_ALLOW_KEYS = new Set([
  'id',
  'nome',
  'nomeSocial',
  'sexo',
  'telefone1',
  'telefone2',
  'dataNascimento',
  'email',
  'cpf',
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
  'status',
  'curriculoStoragePath',
  'curriculoNome',
  'authUid',
  'createdAt',
  'updatedAt',
]);

function expectedStudentEmail(cpfDigits: string): string {
  const hash = createHash('sha256').update(cpfDigits).digest('hex');
  return `${hash}@${STUDENT_AUTH_DOMAIN}`;
}

function toStudentMatchDto(
  fields: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of MATCH_ALLOW_KEYS) {
    if (fields[key] !== undefined) out[key] = fields[key];
  }
  return out;
}

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = {
  ok: true;
  matches: Array<Record<string, unknown>>;
  linked?: number;
};

type Err = { error: string };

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

function decodeFirestoreValue(value: Record<string, unknown> | undefined): unknown {
  if (!value) return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) {
    const parsed = new Date(String(value.timestampValue || ''));
    return Number.isNaN(parsed.getTime()) ? value.timestampValue : parsed;
  }
  if ('arrayValue' in value) {
    const values = (value.arrayValue as { values?: Record<string, unknown>[] })?.values || [];
    return values.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in value) {
    const fields =
      (value.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields ||
      {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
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

  let authUser: { email: string; localId: string } | null;
  try {
    authUser = await lookupIdTokenUser(idToken);
  } catch {
    res.status(503).json({ error: 'Serviço de autenticação indisponível.' });
    return;
  }
  if (!authUser || !isStudentAccountEmail(authUser.email)) {
    res.status(403).json({ error: 'Acesso restrito a estudantes.' });
    return;
  }

  const cpfDigits = normalizeCpf(
    typeof req.body?.cpf === 'string' ? req.body.cpf : ''
  );
  if (cpfDigits.length !== 11) {
    res.status(400).json({ error: 'CPF inválido.' });
    return;
  }
  // Bind lookup to the authenticated student account (email = sha256(cpf)@domain).
  if (
    authUser.email.trim().toLowerCase() !==
    expectedStudentEmail(cpfDigits).toLowerCase()
  ) {
    res.status(403).json({ error: 'CPF não corresponde à conta autenticada.' });
    return;
  }
  const shouldLink = Boolean(req.body?.linkAuthUid);

  const sa = getServiceAccount();
  if (!sa) {
    res.status(503).json({ error: 'Serviço indisponível.' });
    return;
  }

  try {
    const accessToken = await getGoogleAccessToken(
      sa,
      'https://www.googleapis.com/auth/datastore'
    );
    const masked = cpfDigits.replace(
      /^(\d{3})(\d{3})(\d{3})(\d{2})$/,
      '$1.$2.$3-$4'
    );
    const runQuery = async (cpfValue: string) => {
      const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'estagiarios' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'cpf' },
                op: 'EQUAL',
                value: { stringValue: cpfValue },
              },
            },
            limit: 10,
          },
        }),
      });
      if (!response.ok) throw new Error('firestore_query');
      return (await response.json()) as Array<{
        document?: {
          name?: string;
          fields?: Record<string, Record<string, unknown>>;
        };
      }>;
    };

    const [digitsHits, maskedHits] = await Promise.all([
      runQuery(cpfDigits),
      runQuery(masked),
    ]);
    const byId = new Map<string, Record<string, unknown>>();
    for (const row of [...digitsHits, ...maskedHits]) {
      const doc = row.document;
      if (!doc?.name || !doc.fields) continue;
      const id = doc.name.split('/').pop() || '';
      if (!id || byId.has(id)) continue;
      const fields: Record<string, unknown> = { id };
      for (const [key, value] of Object.entries(doc.fields)) {
        fields[key] = decodeFirestoreValue(value);
      }
      byId.set(id, fields);
    }

    let linked = 0;
    if (shouldLink) {
      const uid = authUser.localId;
      const idsToLink = [...byId.keys()].filter((id) => id && id !== uid);
      for (const id of idsToLink) {
        const row = byId.get(id);
        const existingAuth =
          typeof row?.authUid === 'string' ? row.authUid.trim() : '';
        // Never steal a profile already bound to another Auth user.
        if (existingAuth && existingAuth !== uid) continue;
        await patchFirestoreDocument('estagiarios', id, {
          authUid: firestoreString(uid),
        });
        if (row) row.authUid = uid;
        linked += 1;
      }
    }

    res.status(200).json({
      ok: true,
      matches: [...byId.values()].map(toStudentMatchDto),
      ...(shouldLink ? { linked } : {}),
    });
  } catch (error) {
    console.error('student-profile-by-cpf failed:', error);
    res.status(503).json({ error: 'Não foi possível consultar o cadastro.' });
  }
}
