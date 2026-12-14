import type { NextApiRequest, NextApiResponse } from 'next';
import { lookupIdTokenEmail } from '../../../server/firebaseAdmin';
import { isPanelAdminAccess } from '../../../server/panelAccess';
import {
  assertAllowedDrivePath,
  DRIVE_BUCKET,
  getSupabaseAdminClient,
} from '../../../server/supabaseAdmin';

type Ok = { ok: true };
type Err = { error: string };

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

  const path =
    typeof req.body?.path === 'string' ? req.body.path.trim() : '';
  try {
    assertAllowedDrivePath(path);
  } catch {
    res.status(400).json({ error: 'Caminho inválido.' });
    return;
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    res.status(503).json({
      error: 'Configure SUPABASE_SERVICE_ROLE_KEY no ambiente do servidor.',
    });
    return;
  }

  try {
    const { error } = await supabase.storage.from(DRIVE_BUCKET).remove([path]);
    if (error) throw error;
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('drive remove failed:', error);
    res.status(503).json({ error: 'Não foi possível remover o arquivo.' });
  }
}
