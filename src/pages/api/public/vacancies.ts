import type { NextApiRequest, NextApiResponse } from 'next';
import {
  getAvailableVacancies,
  toPublicVacancy,
} from '../../../lib/publicVacancies';
import { queryFirestoreDocuments } from '../../../server/firebaseAdmin';
import type { Entrevista } from '../../../types/firebase';

const RATE_WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_IP = 60;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = { ok: true; vacancies: Entrevista[] };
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
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!consumeRateLimit(clientIp(req))) {
    res.status(429).json({ error: 'Muitas solicitações. Tente novamente em instantes.' });
    return;
  }

  try {
    const rows = await queryFirestoreDocuments(
      'entrevistas',
      'status',
      'EQUAL',
      'agendada',
      200
    );
    const sanitized = rows.map((row) =>
      toPublicVacancy(row as unknown as Entrevista)
    );
    const vacancies = getAvailableVacancies(sanitized);
    res.setHeader(
      'Cache-Control',
      'public, s-maxage=60, stale-while-revalidate=120'
    );
    res.status(200).json({ ok: true, vacancies });
  } catch (error) {
    console.error('public vacancies failed:', error);
    res.status(503).json({ error: 'Não foi possível carregar as vagas.' });
  }
}
