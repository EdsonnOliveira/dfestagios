import type { NextApiRequest, NextApiResponse } from 'next';
import {
  classifyFirestoreFailure,
  getFirestoreDocument,
  lookupIdTokenEmail,
} from '../../../server/firebaseAdmin';
import { isPanelAdminAccess } from '../../../server/panelAccess';
import {
  buildFormLinkPath,
  signFormLink,
  type FormLinkType,
} from '../../../server/formLinkToken';

const FORM_LINK_CREATE_ERRORS = {
  config:
    'Não foi possível assinar o link. Verifique FIREBASE_SERVICE_ACCOUNT_JSON ou FORM_LINK_SECRET.',
  quota:
    'Não foi possível gerar o link: o limite de uso do banco de dados foi atingido. Tente novamente mais tarde.',
  denied:
    'Não foi possível gerar o link: o servidor não tem permissão para acessar o banco de dados.',
  unavailable:
    'Não foi possível gerar o link: o banco de dados está temporariamente indisponível. Tente novamente mais tarde.',
} as const;

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 120;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = {
  ok: true;
  token: string;
  path: string;
  exp: number;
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
    res.status(429).json({ error: 'Muitas solicitações. Tente novamente mais tarde.' });
    return;
  }

  const idToken = readBearer(req);
  if (!idToken) {
    res.status(401).json({ error: 'Não autenticado.' });
    return;
  }

  let email: string | null;
  try {
    email = await lookupIdTokenEmail(idToken);
  } catch {
    res.status(503).json({ error: 'Serviço de autenticação indisponível.' });
    return;
  }
  if (!isPanelAdminAccess(email)) {
    res.status(403).json({ error: 'Acesso restrito ao painel.' });
    return;
  }

  const body = (req.body || {}) as {
    typ?: string;
    clienteId?: string;
    estagiarioId?: string;
    filialId?: string;
  };
  const typ = body.typ === 'aceite' || body.typ === 'contrato' ? body.typ : null;
  const clienteId = typeof body.clienteId === 'string' ? body.clienteId.trim() : '';
  const estagiarioId =
    typeof body.estagiarioId === 'string' ? body.estagiarioId.trim() : '';
  const filialId =
    typeof body.filialId === 'string' ? body.filialId.trim() : '';
  if (!typ || !clienteId || clienteId.length > 128) {
    res.status(400).json({ error: 'Parâmetros inválidos.' });
    return;
  }
  if (estagiarioId && estagiarioId.length > 128) {
    res.status(400).json({ error: 'Parâmetros inválidos.' });
    return;
  }

  try {
    const cliente = await getFirestoreDocument('clientes', clienteId);
    if (!cliente) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }
    if (estagiarioId) {
      const estagiario = await getFirestoreDocument('estagiarios', estagiarioId);
      if (!estagiario) {
        res.status(404).json({ error: 'Estagiário não encontrado.' });
        return;
      }
      if (typ === 'contrato') {
        const linkedIds = Array.isArray(cliente.estagiariosVinculados)
          ? (cliente.estagiariosVinculados as string[])
          : [];
        const linked = linkedIds.includes(estagiarioId);
        const fresh =
          !String(estagiario.cpf || '').trim() &&
          !String(estagiario.rg || '').trim() &&
          !String(estagiario.contratoPdfDrivePath || '').trim() &&
          !String(estagiario.estagioDataInicio || '').trim();
        if (!linked && !fresh) {
          res.status(400).json({
            error:
              'Estagiário já preenchido e não vinculado a este cliente. Gere um link sem estagiário ou vincule antes.',
          });
          return;
        }
      }
    }
    if (filialId) {
      const filiais = Array.isArray(cliente.filiais) ? cliente.filiais : [];
      const ok = filiais.some(
        (item) =>
          item &&
          typeof item === 'object' &&
          String((item as { id?: unknown }).id || '') === filialId
      );
      if (!ok) {
        res.status(400).json({ error: 'Filial inválida para este cliente.' });
        return;
      }
    }

    const token = signFormLink({
      typ: typ as FormLinkType,
      clienteId,
      estagiarioId: estagiarioId || undefined,
      filialId: filialId || undefined,
    });
    const path = buildFormLinkPath({
      typ: typ as FormLinkType,
      clienteId,
      estagiarioId: estagiarioId || undefined,
      filialId: filialId || undefined,
      token,
    });
    const [bodyB64] = token.split('.');
    let exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
    try {
      const padded =
        bodyB64.replace(/-/g, '+').replace(/_/g, '/') +
        '='.repeat((4 - (bodyB64.length % 4)) % 4);
      const raw = Buffer.from(padded, 'base64').toString('utf8');
      const parsed = JSON.parse(raw) as { exp?: number };
      if (typeof parsed.exp === 'number') exp = parsed.exp;
    } catch {
      void 0;
    }
    res.status(200).json({ ok: true, token, path, exp });
  } catch (error) {
    const failure = classifyFirestoreFailure(error);
    console.error('form-link create failed:', {
      kind: failure.kind,
      code: failure.code,
      firestoreHttpStatus: failure.status,
      firestoreStatus: failure.firestoreStatus,
    });
    res.status(503).json({ error: FORM_LINK_CREATE_ERRORS[failure.kind] });
  }
}
