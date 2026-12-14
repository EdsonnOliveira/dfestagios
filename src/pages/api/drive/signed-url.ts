import type { NextApiRequest, NextApiResponse } from 'next';
import { isStudentAccountEmail } from '../../../lib/studentAuth';
import {
  getFirestoreDocument,
  lookupIdTokenUser,
  queryFirestoreDocuments,
} from '../../../server/firebaseAdmin';
import { isPanelAdminAccess } from '../../../server/panelAccess';
import {
  assertAllowedDrivePath,
  DRIVE_BUCKET,
  getSupabaseAdminClient,
} from '../../../server/supabaseAdmin';
import { verifyFormLink } from '../../../server/formLinkToken';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 120;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = { ok: true; url: string };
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

function pathFromEstagiario(doc: Record<string, unknown> | null): string[] {
  if (!doc) return [];
  const paths: string[] = [];
  if (typeof doc.contratoPdfDrivePath === 'string') paths.push(doc.contratoPdfDrivePath);
  const termos = doc.termosDireitosAceite as { pdfDrivePath?: string } | undefined;
  if (typeof termos?.pdfDrivePath === 'string') paths.push(termos.pdfDrivePath);
  return paths;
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

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    res.status(503).json({
      error:
        'Download indisponível. Configure SUPABASE_SERVICE_ROLE_KEY no ambiente do servidor.',
    });
    return;
  }

  const body = (req.body || {}) as { path?: string; token?: string };
  const path = typeof body.path === 'string' ? body.path.trim() : '';
  try {
    assertAllowedDrivePath(path);
  } catch {
    res.status(400).json({ error: 'Caminho inválido.' });
    return;
  }

  const idToken = readBearer(req);
  const formToken = typeof body.token === 'string' ? body.token.trim() : '';

  try {
    let allowed = false;
    let formTokenInvalid = false;

    if (idToken) {
      const user = await lookupIdTokenUser(idToken);
      if (!user) {
        // Expired/invalid Bearer must not block a valid form-link token on the same request.
        if (!formToken) {
          res.status(401).json({ error: 'Não autenticado.' });
          return;
        }
      } else if (isPanelAdminAccess(user.email)) {
        allowed = true;
      } else if (isStudentAccountEmail(user.email)) {
        const own = await getFirestoreDocument('estagiarios', user.localId);
        const byAuth = await queryFirestoreDocuments(
          'estagiarios',
          'authUid',
          'EQUAL',
          user.localId,
          5
        );
        const profiles = [
          ...(own ? [own] : []),
          ...byAuth.filter((item) => item.id !== user.localId),
        ];
        const allowedPaths = new Set<string>();
        for (const profile of profiles) {
          for (const p of pathFromEstagiario(profile)) allowedPaths.add(p.trim());
          if (!profile.id) continue;
          const links = await queryFirestoreDocuments(
            'vinculacoes',
            'estagiarioId',
            'EQUAL',
            String(profile.id),
            20
          );
          for (const link of links) {
            if (typeof link.contratoPdfDrivePath === 'string') {
              allowedPaths.add(link.contratoPdfDrivePath.trim());
            }
            if (typeof link.termosDireitosPdfDrivePath === 'string') {
              allowedPaths.add(link.termosDireitosPdfDrivePath.trim());
            }
          }
        }
        allowed = allowedPaths.has(path);
      }
      // Non-panel / non-owner Auth sessions fall through to form-link below.
    }

    if (!allowed && formToken) {
      const payload = verifyFormLink(formToken);
      if (!payload) {
        formTokenInvalid = true;
      } else if (payload.typ === 'aceite') {
        if (path.startsWith('termo/')) {
          const cliente = await getFirestoreDocument('clientes', payload.c);
          const termos = cliente?.termosAceite as { pdfDrivePath?: string } | undefined;
          allowed = Boolean(termos?.pdfDrivePath && termos.pdfDrivePath.trim() === path);
        }
      } else if (payload.typ === 'contrato' && payload.e) {
        const est = await getFirestoreDocument('estagiarios', payload.e);
        const owned = pathFromEstagiario(est).some((p) => p.trim() === path);
        // Contrato links may only touch contrato/ and termo/ objects.
        allowed =
          owned && (path.startsWith('contrato/') || path.startsWith('termo/'));
      }
    }

    if (!idToken && !formToken) {
      res.status(401).json({ error: 'Não autenticado.' });
      return;
    }

    if (!allowed) {
      if (formTokenInvalid && !idToken) {
        res.status(401).json({ error: 'Link inválido ou expirado.' });
        return;
      }
      res.status(403).json({ error: 'Sem permissão para este arquivo.' });
      return;
    }

    const { data, error } = await supabase.storage
      .from(DRIVE_BUCKET)
      .createSignedUrl(path, 600);
    if (error || !data?.signedUrl) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    res.status(200).json({ ok: true, url: data.signedUrl });
  } catch (error) {
    console.error('drive signed-url failed:', error);
    res.status(503).json({ error: 'Não foi possível gerar o link de download.' });
  }
}
