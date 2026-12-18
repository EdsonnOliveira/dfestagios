import { auth } from '../lib/firebase';
import {
  CancelNfseDto,
  CancelNfseResponse,
  CertificateTestResponse,
  CertificateUploadResponse,
  CreateNfseDpsDto,
  EmitNfseResponse,
  FisqalCertificate,
  MunicipioCobertura,
  NfseServiceStatus,
  NfseStatusTimeline,
} from '../types/fisqal';

class FisqalApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function getProxyBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL não configurada');
  }
  return `${url.replace(/\/$/, '')}/functions/v1/fisqal-proxy`;
}

function getEmailBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL não configurada');
  }
  return `${url.replace(/\/$/, '')}/functions/v1/nfse-email`;
}

async function getAuthHeaders(
  extra?: Record<string, string>,
  companyId?: string
): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Usuário não autenticado');
  }
  const token = await user.getIdToken();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return {
    Authorization: `Bearer ${token}`,
    ...(anonKey ? { apikey: anonKey } : {}),
    ...(companyId ? { 'X-Company-Id': companyId } : {}),
    ...extra,
  };
}

function extractFisqalErrorMessage(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.trim() ? value : null;
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => extractFisqalErrorMessage(item))
      .filter((item): item is string => Boolean(item));
    return parts.length > 0 ? parts.join('; ') : null;
  }
  return null;
}

/**
 * O Fisqal responde GET /v1/nfse/:id/pdf com JSON { url } (link assinado da DANFSe);
 * versões antigas/XML respondem com a URL em texto. Aceita os dois formatos.
 */
export function extractNfsePdfUrl(payload: unknown): string {
  let candidate: unknown = payload;
  if (typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
    const record = payload as { url?: unknown; pdfUrl?: unknown };
    candidate = record.url ?? record.pdfUrl;
  }
  if (typeof candidate !== 'string' || !candidate.trim()) {
    throw new Error('O Fisqal não retornou o link do PDF da NFS-e');
  }
  const url = candidate.trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('O link do PDF da NFS-e retornado pelo Fisqal é inválido');
  }
  try {
    new URL(url);
  } catch {
    throw new Error('O link do PDF da NFS-e retornado pelo Fisqal é inválido');
  }
  return url;
}

export async function parseResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!res.ok) {
    const record =
      typeof payload === 'object' && payload !== null && !Array.isArray(payload)
        ? (payload as { message?: unknown; error?: unknown })
        : null;
    const message =
      (record ? extractFisqalErrorMessage(record.message) : null) ??
      (record ? extractFisqalErrorMessage(record.error) : null) ??
      (typeof payload === 'string' && payload.trim() ? payload : null) ??
      `Erro FISQAL (${res.status})`;
    throw new FisqalApiError(message, res.status);
  }
  return payload as T;
}

async function proxyRequest<T>(
  path: string,
  init?: RequestInit,
  companyId?: string
): Promise<T> {
  const headers = await getAuthHeaders(
    init?.headers as Record<string, string> | undefined,
    companyId
  );
  const res = await fetch(`${getProxyBaseUrl()}${path}`, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  return parseResponse<T>(res);
}

export const fisqalService = {
  async listCertificates(companyId: string): Promise<FisqalCertificate[]> {
    return proxyRequest<FisqalCertificate[]>(
      '/certificates',
      { method: 'GET' },
      companyId
    );
  },

  async uploadCertificate(
    companyId: string,
    nome: string,
    password: string,
    file: File
  ): Promise<CertificateUploadResponse> {
    const formData = new FormData();
    formData.append('nome', nome);
    formData.append('password', password);
    formData.append('file', file, file.name);
    const headers = await getAuthHeaders(undefined, companyId);
    const res = await fetch(`${getProxyBaseUrl()}/certificates`, {
      method: 'POST',
      headers,
      body: formData,
    });
    return parseResponse<CertificateUploadResponse>(res);
  },

  async testCertificate(
    companyId: string,
    certificateId: string
  ): Promise<CertificateTestResponse> {
    return proxyRequest<CertificateTestResponse>(
      `/certificates/${certificateId}/test`,
      { method: 'POST' },
      companyId
    );
  },

  async emitNfse(
    payload: CreateNfseDpsDto,
    idempotencyKey?: string
  ): Promise<EmitNfseResponse> {
    const extra: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idempotencyKey) {
      extra['Idempotency-Key'] = idempotencyKey;
    }
    return proxyRequest<EmitNfseResponse>(
      '/nfse',
      {
        method: 'POST',
        headers: extra,
        body: JSON.stringify(payload),
      },
      payload.companyId
    );
  },

  async getNfseStatus(dpsId: string): Promise<NfseStatusTimeline> {
    return proxyRequest<NfseStatusTimeline>(`/nfse/${dpsId}/status`, {
      method: 'GET',
    });
  },

  async cancelNfse(
    dpsId: string,
    payload: CancelNfseDto
  ): Promise<CancelNfseResponse> {
    return proxyRequest<CancelNfseResponse>(`/nfse/${dpsId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async getNfsePdfUrl(dpsId: string): Promise<string> {
    const payload = await proxyRequest<unknown>(`/nfse/${dpsId}/pdf`, {
      method: 'GET',
    });
    return extractNfsePdfUrl(payload);
  },

  async getNfseXmlUrl(dpsId: string): Promise<string> {
    return proxyRequest<string>(`/nfse/${dpsId}/xml`, { method: 'GET' });
  },

  async getMunicipioCobertura(
    codigoIbge: string,
    fiscalAmbiente?: string
  ): Promise<MunicipioCobertura> {
    const params = fiscalAmbiente
      ? `?fiscalAmbiente=${encodeURIComponent(fiscalAmbiente)}`
      : '';
    return proxyRequest<MunicipioCobertura>(
      `/nfse/municipios/${codigoIbge}/cobertura${params}`,
      { method: 'GET' }
    );
  },

  async getServiceStatus(companyId: string): Promise<NfseServiceStatus> {
    return proxyRequest<NfseServiceStatus>(
      '/nfse/status/service',
      { method: 'GET' },
      companyId
    );
  },

  async sendNfseEmail(params: {
    to: string;
    dpsId: string;
    clienteNome?: string;
  }): Promise<void> {
    const headers = await getAuthHeaders({
      'Content-Type': 'application/json',
    });
    const res = await fetch(getEmailBaseUrl(), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    await parseResponse<{ ok: boolean }>(res);
  },
};

export { FisqalApiError };
