import type { NextApiRequest, NextApiResponse } from 'next';
import { safeWhatsAppUrl } from '../../../lib/safeExternalUrl';
import {
  classifyFirestoreFailure,
  listFirestoreCollection,
} from '../../../server/firebaseAdmin';

type PublicGrupo = {
  id: string;
  titulo: string;
  link: string;
  createdAt: string | null;
  updatedAt: string | null;
};

const SERVER_CACHE_TTL_MS = 10 * 60_000;
const SERVER_STALE_MAX_MS = 24 * 60 * 60_000;

let cachedGrupos: { storedAt: number; grupos: PublicGrupo[] } | null = null;
let inflightGrupos: Promise<PublicGrupo[]> | null = null;

function toIso(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

async function loadGrupos(): Promise<PublicGrupo[]> {
  const rows = await listFirestoreCollection('grupos', 500);
  const grupos: PublicGrupo[] = [];
  for (const row of rows) {
    grupos.push({
      id: String(row.id ?? ''),
      titulo: String(row.titulo ?? ''),
      link: safeWhatsAppUrl(String(row.link ?? '')) ?? '',
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    });
  }
  return grupos;
}

async function getGruposWithCache(): Promise<PublicGrupo[]> {
  const now = Date.now();
  if (cachedGrupos && now - cachedGrupos.storedAt < SERVER_CACHE_TTL_MS) {
    return cachedGrupos.grupos;
  }
  if (!inflightGrupos) {
    inflightGrupos = loadGrupos()
      .then((grupos) => {
        cachedGrupos = { storedAt: Date.now(), grupos };
        return grupos;
      })
      .finally(() => {
        inflightGrupos = null;
      });
  }
  try {
    return await inflightGrupos;
  } catch (error) {
    if (cachedGrupos && Date.now() - cachedGrupos.storedAt < SERVER_STALE_MAX_MS) {
      return cachedGrupos.grupos;
    }
    throw error;
  }
}

type Ok = { ok: true; grupos: PublicGrupo[] };
type Err = { error: string };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Ok | Err>
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const grupos = await getGruposWithCache();
    res.setHeader(
      'Cache-Control',
      'public, s-maxage=600, stale-while-revalidate=3600'
    );
    res.status(200).json({ ok: true, grupos });
  } catch (error) {
    const failure = classifyFirestoreFailure(error);
    console.error('public grupos failed:', {
      kind: failure.kind,
      code: failure.code,
      firestoreHttpStatus: failure.status,
      firestoreStatus: failure.firestoreStatus,
    });
    res.status(503).json({ error: 'Não foi possível carregar os grupos.' });
  }
}
