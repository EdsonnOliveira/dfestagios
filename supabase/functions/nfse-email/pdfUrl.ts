// Validação da URL do PDF (DANFSe) antes de baixá-lo para anexar no e-mail.
// Proteção contra SSRF: somente HTTPS, sem credenciais na URL, porta padrão e
// apenas hosts/caminhos conhecidos do Fisqal.

const SIGNED_STORAGE_PATH = '/storage/v1/object/sign/nfse-documents/';

function isFisqalHost(hostname: string): boolean {
  return hostname === 'api.fisqal.com.br' || hostname.endsWith('.fisqal.com.br');
}

function isSupabaseStorageHost(hostname: string): boolean {
  // Ex.: mopkhlbdwetiisekbiei.supabase.co (sem aceitar o domínio raiz nem sufixos parecidos)
  return /^[a-z0-9-]+\.supabase\.co$/.test(hostname);
}

export function isAllowedPdfUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const hostname = parsed.hostname.toLowerCase();
    if (isFisqalHost(hostname)) return true;
    if (
      isSupabaseStorageHost(hostname) &&
      parsed.pathname.startsWith(SIGNED_STORAGE_PATH) &&
      parsed.pathname.length > SIGNED_STORAGE_PATH.length
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Extrai a URL do PDF da resposta de GET /v1/nfse/:id/pdf, que pode ser
 * JSON ({ url } ou { pdfUrl }) ou a própria URL em texto.
 */
export function extractPdfUrlFromBody(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (typeof parsed === 'string') return parsed.trim() || null;
    if (typeof parsed === 'object' && parsed !== null) {
      const record = parsed as { url?: unknown; pdfUrl?: unknown };
      const candidate = record.url ?? record.pdfUrl;
      return typeof candidate === 'string' && candidate.trim()
        ? candidate.trim()
        : null;
    }
    return null;
  } catch {
    return trimmed;
  }
}
