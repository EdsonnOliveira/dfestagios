import type { NextApiRequest, NextApiResponse } from 'next';
import { lookupCnpjOnServer } from '../../../server/cnpjLookup';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 60;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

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

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!consumeRateLimit(clientIp(req))) {
    res.status(429).json({ error: 'Muitas consultas. Tente novamente mais tarde.' });
    return;
  }
  const raw = typeof req.query.cnpj === 'string' ? req.query.cnpj : '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 14) {
    res.status(400).json({ error: 'CNPJ inválido' });
    return;
  }
  try {
    const data = await lookupCnpjOnServer(digits);
    if (!data) {
      res.status(404).json({ error: 'CNPJ não encontrado' });
      return;
    }
    res.status(200).json(data);
  } catch (error) {
    console.error('CNPJ lookup failed:', error);
    res.status(502).json({ error: 'Falha ao consultar CNPJ' });
  }
}
