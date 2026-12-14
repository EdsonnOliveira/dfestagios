import { auth } from './firebase';

export type CreateFormLinkInput = {
  typ: 'contrato' | 'aceite';
  clienteId: string;
  estagiarioId?: string;
  filialId?: string;
};

export type CreateFormLinkResult = {
  token: string;
  path: string;
  url: string;
  exp: number;
};

export async function createSignedFormLink(
  input: CreateFormLinkInput
): Promise<CreateFormLinkResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Faça login no painel para gerar o link.');
  }
  const idToken = await user.getIdToken();
  const res = await fetch('/api/form-link/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      typ: input.typ,
      clienteId: input.clienteId,
      ...(input.estagiarioId ? { estagiarioId: input.estagiarioId } : {}),
      ...(input.filialId ? { filialId: input.filialId } : {}),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string;
    path?: string;
    exp?: number;
    error?: string;
  };
  if (!res.ok || !body.ok || !body.token || !body.path) {
    throw new Error(body.error || 'Não foi possível gerar o link assinado.');
  }
  const origin =
    typeof window !== 'undefined' ? window.location.origin : '';
  return {
    token: body.token,
    path: body.path,
    url: `${origin}${body.path}`,
    exp: body.exp || 0,
  };
}

export type ResolveFormLinkResult = {
  typ: 'contrato' | 'aceite';
  clienteId: string;
  estagiarioId?: string;
  filialId?: string;
  cliente: import('../types/firebase').Cliente;
  estagiario: import('../types/firebase').Estagiario | null;
  linkedToCliente: boolean;
  freshEstagiario: boolean;
};

export async function resolveSignedFormLink(params: {
  token: string;
  clienteId?: string;
  estagiarioId?: string;
}): Promise<ResolveFormLinkResult> {
  const qs = new URLSearchParams({ t: params.token });
  if (params.clienteId) qs.set('clienteId', params.clienteId);
  if (params.estagiarioId) qs.set('estagiarioId', params.estagiarioId);
  const res = await fetch(`/api/form-link/resolve?${qs.toString()}`);
  const body = (await res.json().catch(() => ({}))) as ResolveFormLinkResult & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || 'Link inválido ou expirado.');
  }
  return body;
}

export async function commitSignedContrato(input: {
  token: string;
  estagiario: Record<string, unknown>;
  estagiarioId?: string;
  clienteNome?: string;
  registerContratoLog?: boolean;
  contratoPdfDriveProof?: string;
  termosPdfDriveProof?: string;
}): Promise<{ estagiarioId: string; vinculacaoId?: string; linked: boolean }> {
  const res = await fetch('/api/form-link/commit-contrato', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    estagiarioId?: string;
    vinculacaoId?: string;
    linked?: boolean;
    error?: string;
  };
  if (!res.ok || !body.ok || !body.estagiarioId) {
    throw new Error(body.error || 'Não foi possível salvar o contrato.');
  }
  return {
    estagiarioId: body.estagiarioId,
    ...(body.vinculacaoId ? { vinculacaoId: body.vinculacaoId } : {}),
    linked: Boolean(body.linked),
  };
}

export async function commitSignedAceite(input: {
  token: string;
  termosAceite: Record<string, unknown>;
  pdfDriveProof?: string;
}): Promise<void> {
  const res = await fetch('/api/form-link/commit-aceite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || 'Não foi possível registrar o aceite.');
  }
}
