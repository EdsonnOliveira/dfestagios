const secretCache = new Map<string, string>();

export async function resolveSecret(name: string): Promise<string | null> {
  const cached = secretCache.get(name);
  if (cached) return cached;

  const fromEnv = Deno.env.get(name)?.trim();
  if (fromEnv) {
    secretCache.set(name, fromEnv);
    return fromEnv;
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return null;

  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/get_edge_secret`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ secret_name: name }),
  });

  if (!res.ok) return null;
  const value = await res.json();
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  secretCache.set(name, trimmed);
  return trimmed;
}
