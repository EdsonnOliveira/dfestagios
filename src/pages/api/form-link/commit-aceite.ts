import type { NextApiRequest, NextApiResponse } from 'next';
import { formLinkFailureMessage } from '../../../server/formLinkErrors';
import {
  getFirestoreDocument,
  patchFirestoreData,
} from '../../../server/firebaseAdmin';
import {
  verifyDriveUploadProof,
  verifyFormLink,
} from '../../../server/formLinkToken';
import { isSafeDrivePathValue } from '../../../server/supabaseAdmin';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 30;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = { ok: true };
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

  const body = (req.body || {}) as {
    token?: string;
    termosAceite?: Record<string, unknown>;
    pdfDriveProof?: string;
  };
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const payload = verifyFormLink(token);
  if (!payload || payload.typ !== 'aceite') {
    res.status(401).json({ error: 'Link inválido ou expirado.' });
    return;
  }

  const termos = body.termosAceite;
  if (!termos || typeof termos !== 'object') {
    res.status(400).json({ error: 'Dados de aceite inválidos.' });
    return;
  }
  if (termos.aceito !== true) {
    res.status(400).json({ error: 'Aceite não confirmado.' });
    return;
  }
  const nome = String(termos.nomeSignatario || '').trim().slice(0, 200);
  if (!nome) {
    res.status(400).json({ error: 'Informe o nome do responsável.' });
    return;
  }

  try {
    const cliente = await getFirestoreDocument('clientes', payload.c);
    if (!cliente) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }

    let pdfDrivePath: string | undefined;
    if (typeof termos.pdfDrivePath === 'string' && termos.pdfDrivePath.trim()) {
      const path = termos.pdfDrivePath.trim();
      if (!isSafeDrivePathValue(path) || !path.startsWith('termo/')) {
        res.status(400).json({ error: 'Caminho de arquivo inválido.' });
        return;
      }
      const existing =
        (cliente.termosAceite as { pdfDrivePath?: string } | undefined)
          ?.pdfDrivePath?.trim() || '';
      const proof =
        typeof body.pdfDriveProof === 'string' ? body.pdfDriveProof.trim() : '';
      if (path === existing) {
        pdfDrivePath = path;
      } else if (proof && verifyDriveUploadProof(token, path, proof)) {
        pdfDrivePath = path;
      } else {
        res.status(400).json({ error: 'Upload de arquivo não verificado.' });
        return;
      }
    }

    const sanitized = {
      aceito: true,
      nomeSignatario: nome,
      ...(typeof termos.cargoSignatario === 'string' && termos.cargoSignatario.trim()
        ? { cargoSignatario: termos.cargoSignatario.trim() }
        : {}),
      ...(typeof termos.emailSignatario === 'string' && termos.emailSignatario.trim()
        ? { emailSignatario: termos.emailSignatario.trim() }
        : {}),
      aceitoEm:
        termos.aceitoEm instanceof Date
          ? termos.aceitoEm
          : typeof termos.aceitoEm === 'string'
            ? new Date(termos.aceitoEm)
            : new Date(),
      ...(typeof termos.userAgent === 'string'
        ? { userAgent: termos.userAgent.slice(0, 500) }
        : {}),
      ...(pdfDrivePath ? { pdfDrivePath } : {}),
      ...(typeof termos.versaoTermos === 'string'
        ? { versaoTermos: termos.versaoTermos }
        : {}),
    };

    await patchFirestoreData('clientes', payload.c, {
      termosAceite: sanitized,
      updatedAt: new Date(),
    });

    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('commit-aceite failed:', error);
    res.status(503).json({ error: formLinkFailureMessage(error, 'registrar o aceite', 'Não foi possível registrar o aceite.') });
  }
}
