import { createHmac, timingSafeEqual, createHash } from 'crypto';
import { getServiceAccount } from './firebaseAdmin';

export type FormLinkType = 'contrato' | 'aceite';

export type FormLinkPayload = {
  typ: FormLinkType;
  c: string;
  e?: string;
  f?: string;
  exp: number;
};

const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function base64Url(input: Buffer | string): string {
  const buffer = typeof input === 'string' ? Buffer.from(input) : input;
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  return Buffer.from(padded + pad, 'base64');
}

function resolveSigningSecret(): string | null {
  const explicit = process.env.FORM_LINK_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const sa = getServiceAccount();
  if (!sa?.private_key) return null;
  return createHash('sha256')
    .update(`form-link:${sa.client_email}:${sa.private_key}`)
    .digest('hex');
}

export function signFormLink(
  input: {
    typ: FormLinkType;
    clienteId: string;
    estagiarioId?: string;
    filialId?: string;
    ttlSeconds?: number;
  }
): string {
  const secret = resolveSigningSecret();
  if (!secret) throw new Error('missing_form_link_secret');
  const clienteId = input.clienteId.trim();
  if (!clienteId) throw new Error('invalid_cliente');
  const payload: FormLinkPayload = {
    typ: input.typ,
    c: clienteId,
    exp: Math.floor(Date.now() / 1000) + (input.ttlSeconds ?? DEFAULT_TTL_SECONDS),
  };
  const estagiarioId = input.estagiarioId?.trim();
  if (estagiarioId) payload.e = estagiarioId;
  const filialId = input.filialId?.trim();
  if (filialId) payload.f = filialId;
  const body = base64Url(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(body).digest();
  return `${body}.${base64Url(sig)}`;
}

export function verifyFormLink(token: string): FormLinkPayload | null {
  const secret = resolveSigningSecret();
  if (!secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sigPart] = parts;
  if (!body || !sigPart) return null;
  const expected = createHmac('sha256', secret).update(body).digest();
  let actual: Buffer;
  try {
    actual = fromBase64Url(sigPart);
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }
  try {
    const payload = JSON.parse(fromBase64Url(body).toString('utf8')) as FormLinkPayload;
    if (payload.typ !== 'contrato' && payload.typ !== 'aceite') return null;
    if (typeof payload.c !== 'string' || !payload.c.trim()) return null;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      typ: payload.typ,
      c: payload.c.trim(),
      ...(typeof payload.e === 'string' && payload.e.trim()
        ? { e: payload.e.trim() }
        : {}),
      ...(typeof payload.f === 'string' && payload.f.trim()
        ? { f: payload.f.trim() }
        : {}),
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function buildFormLinkPath(payload: {
  typ: FormLinkType;
  clienteId: string;
  estagiarioId?: string;
  filialId?: string;
  token: string;
}): string {
  const params = new URLSearchParams({ t: payload.token });
  params.set('clienteId', payload.clienteId);
  if (payload.estagiarioId) params.set('estagiarioId', payload.estagiarioId);
  if (payload.filialId) params.set('filialId', payload.filialId);
  const page =
    payload.typ === 'aceite' ? '/aceite-termos' : '/formulario-contrato-estagio';
  return `${page}?${params.toString()}`;
}

const UPLOAD_PROOF_TTL_SECONDS = 60 * 60 * 6; // 6h — enough for a form session

/**
 * Binds a Drive path to a form-link token so commit endpoints cannot attach
 * arbitrary existing storage objects (Drive IDOR via path smuggling).
 */
export function signDriveUploadProof(formToken: string, path: string): string {
  const secret = resolveSigningSecret();
  if (!secret) throw new Error('missing_form_link_secret');
  const exp = Math.floor(Date.now() / 1000) + UPLOAD_PROOF_TTL_SECONDS;
  const body = base64Url(JSON.stringify({ p: path.trim(), t: formToken, exp }));
  const sig = createHmac('sha256', secret).update(`upload-proof:${body}`).digest();
  return `${body}.${base64Url(sig)}`;
}

export function verifyDriveUploadProof(
  formToken: string,
  path: string,
  proof: string
): boolean {
  const secret = resolveSigningSecret();
  if (!secret || !formToken.trim() || !path.trim() || !proof.trim()) return false;
  const parts = proof.split('.');
  if (parts.length !== 2) return false;
  const [body, sigPart] = parts;
  if (!body || !sigPart) return false;
  const expected = createHmac('sha256', secret).update(`upload-proof:${body}`).digest();
  let actual: Buffer;
  try {
    actual = fromBase64Url(sigPart);
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return false;
  }
  try {
    const payload = JSON.parse(fromBase64Url(body).toString('utf8')) as {
      p?: string;
      t?: string;
      exp?: number;
    };
    if (typeof payload.p !== 'string' || typeof payload.t !== 'string') return false;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return false;
    }
    return payload.p === path.trim() && payload.t === formToken;
  } catch {
    return false;
  }
}
