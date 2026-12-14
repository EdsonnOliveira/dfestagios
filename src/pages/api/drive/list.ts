import type { NextApiRequest, NextApiResponse } from 'next';
import { lookupIdTokenEmail } from '../../../server/firebaseAdmin';
import { isPanelAdminAccess } from '../../../server/panelAccess';
import {
  DRIVE_BUCKET,
  getSupabaseAdminClient,
} from '../../../server/supabaseAdmin';

type DriveCategory = 'contrato' | 'termo' | 'outro';
const NAME_MARKER = '###';

type Row = {
  storageName: string;
  fullPath: string;
  category: DriveCategory;
  displayName: string;
  createdAt: string | null;
  size: number | null;
  mimeType: string | null;
};

type Ok = { ok: true; files: Row[] };
type Err = { error: string };

function readBearer(req: NextApiRequest): string {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function displayNameFromStorageName(storageName: string): string {
  const i = storageName.indexOf(NAME_MARKER);
  if (i === -1) return storageName;
  return storageName.slice(i + NAME_MARKER.length);
}

function fileSizeFromMetadata(metadata: Record<string, unknown> | undefined): number | null {
  if (!metadata) return null;
  const raw = metadata.size;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function fileMimeTypeFromMetadata(
  metadata: Record<string, unknown> | undefined
): string | null {
  if (!metadata) return null;
  for (const value of [metadata.mimetype, metadata.contentType]) {
    if (typeof value === 'string' && value.trim()) return value.trim().toLowerCase();
  }
  return null;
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

  try {
    const categories: DriveCategory[] = ['contrato', 'termo', 'outro'];
    const rows: Row[] = [];
    for (const cat of categories) {
      const { data, error } = await supabase.storage.from(DRIVE_BUCKET).list(cat, {
        limit: 200,
        sortBy: { column: 'created_at', order: 'desc' },
      });
      if (error) throw error;
      for (const obj of data ?? []) {
        if (!obj.name) continue;
        rows.push({
          storageName: obj.name,
          fullPath: `${cat}/${obj.name}`,
          category: cat,
          displayName: displayNameFromStorageName(obj.name),
          createdAt: obj.created_at ?? null,
          size: fileSizeFromMetadata(obj.metadata as Record<string, unknown> | undefined),
          mimeType: fileMimeTypeFromMetadata(
            obj.metadata as Record<string, unknown> | undefined
          ),
        });
      }
    }
    rows.sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });
    res.status(200).json({ ok: true, files: rows });
  } catch (error) {
    console.error('drive list failed:', error);
    res.status(503).json({ error: 'Não foi possível listar arquivos.' });
  }
}
