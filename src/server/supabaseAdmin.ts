import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let adminClient: SupabaseClient | null = null;

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  if (!adminClient) {
    adminClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return adminClient;
}

export const DRIVE_BUCKET = 'painel-drive';

const ALLOWED_DRIVE_PREFIXES = ['contrato/', 'termo/', 'outro/'] as const;

export function assertAllowedDrivePath(fullPath: string): void {
  const path = fullPath.trim();
  if (
    !path ||
    path.includes('..') ||
    path.includes('\\') ||
    !ALLOWED_DRIVE_PREFIXES.some((prefix) => path.startsWith(prefix))
  ) {
    throw new Error('Caminho de arquivo não autorizado.');
  }
}

export function isSafeDrivePathValue(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  try {
    assertAllowedDrivePath(path);
    return true;
  } catch {
    return false;
  }
}
