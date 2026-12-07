CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;

CREATE OR REPLACE FUNCTION public.get_edge_secret(secret_name text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = vault, public
AS $$
DECLARE
  result text;
BEGIN
  IF secret_name IS NULL OR secret_name NOT IN (
    'FISQAL_API_KEY',
    'RESEND_API_KEY',
    'FIREBASE_WEB_API_KEY',
    'RESEND_FROM_EMAIL',
    'FIREBASE_SERVICE_ACCOUNT_JSON'
  ) THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret
  INTO result
  FROM vault.decrypted_secrets
  WHERE name = secret_name
  LIMIT 1;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_edge_secret(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_edge_secret(text) FROM anon;
REVOKE ALL ON FUNCTION public.get_edge_secret(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_edge_secret(text) TO service_role;
