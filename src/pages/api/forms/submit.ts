import type { NextApiRequest, NextApiResponse } from 'next';
import {
  createFirestoreDocument,
  getFirestoreDocument,
} from '../../../server/firebaseAdmin';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 30;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = { ok: true; id: string };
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

function formFieldNames(form: Record<string, unknown>): Set<string> {
  const names = new Set<string>();
  const fields = form.fields;
  if (!Array.isArray(fields)) return names;
  for (const field of fields) {
    if (!field || typeof field !== 'object') continue;
    const name = String((field as { name?: unknown }).name || '').trim();
    if (name) names.add(name);
  }
  return names;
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
    res.status(429).json({ error: 'Muitos envios. Tente novamente mais tarde.' });
    return;
  }

  const body = (req.body || {}) as {
    formId?: string;
    formSlug?: string;
    answers?: Record<string, unknown>;
  };
  const formId = typeof body.formId === 'string' ? body.formId.trim() : '';
  const formSlug = typeof body.formSlug === 'string' ? body.formSlug.trim() : '';
  if (!formId || !formSlug || formId.length > 80 || formSlug.length > 80) {
    res.status(400).json({ error: 'Parâmetros inválidos.' });
    return;
  }

  const rawAnswers =
    body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
      ? body.answers
      : null;
  if (!rawAnswers) {
    res.status(400).json({ error: 'Respostas inválidas.' });
    return;
  }

  try {
    const form = await getFirestoreDocument('forms', formId);
    if (!form || form.isActive !== true) {
      res.status(404).json({ error: 'Formulário indisponível.' });
      return;
    }
    if (String(form.slug || '') !== formSlug) {
      res.status(400).json({ error: 'Formulário inválido.' });
      return;
    }

    const allowedNames = formFieldNames(form);
    if (allowedNames.size === 0) {
      res.status(400).json({ error: 'Formulário sem campos.' });
      return;
    }

    const sanitized: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawAnswers)) {
      if (typeof value !== 'string') continue;
      const name = key.trim().slice(0, 80);
      if (!name || !allowedNames.has(name)) continue;
      sanitized[name] = value.trim().slice(0, 2000);
      if (Object.keys(sanitized).length >= 40) break;
    }

    const id = await createFirestoreDocument('formResponses', {
      formId,
      formSlug,
      answers: sanitized,
      createdAt: new Date(),
    });
    res.status(200).json({ ok: true, id });
  } catch (error) {
    console.error('forms submit failed:', error);
    res.status(503).json({ error: 'Não foi possível enviar o formulário.' });
  }
}
