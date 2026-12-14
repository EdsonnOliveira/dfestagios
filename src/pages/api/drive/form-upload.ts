import type { NextApiRequest, NextApiResponse } from 'next';
import { randomUUID } from 'crypto';
import {
  signDriveUploadProof,
  verifyFormLink,
} from '../../../server/formLinkToken';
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

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 40;
const NAME_MARKER = '###';
const ALLOWED = new Set(['contrato', 'termo']);

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = { ok: true; path: string; proof: string };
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
  if (!consumeRateLimit(clientIp(req))) {
    res.status(429).json({ error: 'Muitos uploads. Tente novamente mais tarde.' });
    return;
  }

  const token =
    typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const payload = verifyFormLink(token);
  if (!payload) {
    res.status(401).json({ error: 'Link inválido ou expirado.' });
    return;
  }

  const category =
    typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  if (!ALLOWED.has(category)) {
    res.status(400).json({ error: 'Categoria inválida.' });
    return;
  }
  if (payload.typ === 'aceite' && category !== 'termo') {
    res.status(403).json({ error: 'Upload não autorizado para este link.' });
    return;
  }
  if (payload.typ === 'contrato' && category !== 'contrato' && category !== 'termo') {
    res.status(403).json({ error: 'Upload não autorizado para este link.' });
    return;
  }

  const fileName =
    typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
  const contentType =
    typeof req.body?.contentType === 'string'
      ? req.body.contentType.trim()
      : 'application/pdf';
  const base64 =
    typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64 : '';
  if (!fileName || !base64) {
    res.status(400).json({ error: 'Upload inválido.' });
    return;
  }

  const lowerName = fileName.toLowerCase();
  const isPdf =
    /^application\/pdf$/i.test(contentType) || lowerName.endsWith('.pdf');
  const isDocx =
    /wordprocessingml\.document/i.test(contentType) ||
    lowerName.endsWith('.docx');
  // Legacy .doc is OLE (D0 CF…), not ZIP — keep distinct from DOCX.
  const isLegacyDoc =
    /^application\/msword$/i.test(contentType) || lowerName.endsWith('.doc');
  if (category === 'termo' && !isPdf) {
    res.status(400).json({ error: 'Apenas PDF é permitido para termos.' });
    return;
  }
  if (category === 'contrato' && !isPdf && !isDocx && !isLegacyDoc) {
    res.status(400).json({ error: 'Contrato deve ser PDF ou Word.' });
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
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length || buffer.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'Arquivo inválido ou muito grande.' });
      return;
    }
    if (isPdf) {
      if (buffer.subarray(0, 4).toString('utf8') !== '%PDF') {
        res.status(400).json({ error: 'Arquivo PDF inválido.' });
        return;
      }
    } else if (isDocx) {
      // DOCX is a ZIP package (PK…)
      if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        res.status(400).json({ error: 'Arquivo Word inválido.' });
        return;
      }
    } else if (isLegacyDoc) {
      // Classic .doc is OLE Compound File (D0 CF 11 E0…)
      if (
        buffer.length < 4 ||
        buffer[0] !== 0xd0 ||
        buffer[1] !== 0xcf ||
        buffer[2] !== 0x11 ||
        buffer[3] !== 0xe0
      ) {
        res.status(400).json({ error: 'Arquivo Word inválido.' });
        return;
      }
    }
    const storageName = `${randomUUID()}${NAME_MARKER}${sanitizeOriginalFileName(fileName)}`;
    const path = `${category}/${storageName}`;
    const storedType = isPdf
      ? 'application/pdf'
      : isLegacyDoc
        ? 'application/msword'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const { error } = await supabase.storage.from(DRIVE_BUCKET).upload(path, buffer, {
      contentType: storedType,
      upsert: false,
    });
    if (error) throw error;
    const proof = signDriveUploadProof(token, path);
    res.status(200).json({ ok: true, path, proof });
  } catch (error) {
    console.error('drive form-upload failed:', error);
    res.status(503).json({ error: 'Não foi possível enviar o arquivo.' });
  }
}
