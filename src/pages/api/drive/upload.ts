import type { NextApiRequest, NextApiResponse } from 'next';
import { randomUUID } from 'crypto';
import { lookupIdTokenEmail } from '../../../server/firebaseAdmin';
import { isPanelAdminAccess } from '../../../server/panelAccess';
import {
  DRIVE_BUCKET,
  getSupabaseAdminClient,
} from '../../../server/supabaseAdmin';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '12mb',
    },
  },
};

type Ok = { ok: true; path: string };
type Err = { error: string };

const NAME_MARKER = '###';
const ALLOWED = new Set(['contrato', 'termo', 'outro']);

function readBearer(req: NextApiRequest): string {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function sanitizeOriginalFileName(name: string): string {
  return name.replace(/[^\w.\-()+ ]/g, '_').trim() || 'arquivo';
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

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    res.status(503).json({
      error: 'Configure SUPABASE_SERVICE_ROLE_KEY no ambiente do servidor.',
    });
    return;
  }

  const category =
    typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  const fileName =
    typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
  const contentTypeRaw =
    typeof req.body?.contentType === 'string'
      ? req.body.contentType.trim().toLowerCase()
      : 'application/pdf';
  const base64 =
    typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64 : '';

  if (!ALLOWED.has(category) || !fileName || !base64) {
    res.status(400).json({ error: 'Upload inválido.' });
    return;
  }

  const allowedMime = new Set([
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
  ]);
  if (!allowedMime.has(contentTypeRaw)) {
    res.status(400).json({ error: 'Tipo de arquivo não permitido.' });
    return;
  }

  try {
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length || buffer.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'Arquivo inválido ou muito grande.' });
      return;
    }
    if (contentTypeRaw === 'application/pdf') {
      if (buffer.subarray(0, 4).toString('utf8') !== '%PDF') {
        res.status(400).json({ error: 'Arquivo PDF inválido.' });
        return;
      }
    }
    const storageName = `${randomUUID()}${NAME_MARKER}${sanitizeOriginalFileName(fileName)}`;
    const path = `${category}/${storageName}`;
    const { error } = await supabase.storage.from(DRIVE_BUCKET).upload(path, buffer, {
      contentType: contentTypeRaw,
      upsert: false,
    });
    if (error) throw error;
    res.status(200).json({ ok: true, path });
  } catch (error) {
    console.error('drive upload failed:', error);
    res.status(503).json({ error: 'Não foi possível enviar o arquivo.' });
  }
}
