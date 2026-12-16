import type { NextApiRequest, NextApiResponse } from 'next';
import { formLinkFailureMessage } from '../../../server/formLinkErrors';
import { toPublicClientView } from '../../../lib/studentPortal';
import { getFirestoreDocument } from '../../../server/firebaseAdmin';
import { verifyFormLink } from '../../../server/formLinkToken';
import type { Cliente, Estagiario } from '../../../types/firebase';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 120;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = {
  ok: true;
  typ: 'contrato' | 'aceite';
  clienteId: string;
  estagiarioId?: string;
  filialId?: string;
  cliente: Cliente;
  estagiario: Estagiario | null;
  linkedToCliente: boolean;
  freshEstagiario: boolean;
};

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

function isFreshContractLinkEstagiario(estagiario: Estagiario): boolean {
  return (
    !estagiario.cpf?.trim() &&
    !estagiario.rg?.trim() &&
    !estagiario.contratoPdfDrivePath?.trim() &&
    !estagiario.estagioDataInicio?.trim()
  );
}

function toPublicEstagiario(estagiario: Estagiario): Estagiario {
  return {
    id: estagiario.id,
    nome: estagiario.nome,
    nomeSocial: estagiario.nomeSocial,
    sexo: estagiario.sexo,
    telefone1: estagiario.telefone1,
    telefone2: estagiario.telefone2,
    dataNascimento: estagiario.dataNascimento,
    email: estagiario.email,
    cpf: estagiario.cpf,
    rg: estagiario.rg,
    orgaoEmissor: estagiario.orgaoEmissor,
    uf: estagiario.uf,
    cidade: estagiario.cidade,
    bairro: estagiario.bairro,
    cep: estagiario.cep,
    endereco: estagiario.endereco,
    complemento: estagiario.complemento,
    grauInstrucao: estagiario.grauInstrucao,
    anoEscolar: estagiario.anoEscolar,
    curso: estagiario.curso,
    periodoCurso: estagiario.periodoCurso,
    matricula: estagiario.matricula,
    status: estagiario.status,
    contratoPdfDrivePath: estagiario.contratoPdfDrivePath,
    termosDireitosAceite: estagiario.termosDireitosAceite,
    estagioDataInicio: estagiario.estagioDataInicio,
    estagioValorBolsa: estagiario.estagioValorBolsa,
    estagioFuncao: estagiario.estagioFuncao,
    estagioHorarioEntrada: estagiario.estagioHorarioEntrada,
    estagioHorarioSaida: estagiario.estagioHorarioSaida,
    instituicaoEnsinoNome: estagiario.instituicaoEnsinoNome,
    instituicaoEnsinoCnpj: estagiario.instituicaoEnsinoCnpj,
    instituicaoCep: estagiario.instituicaoCep,
    instituicaoEndereco: estagiario.instituicaoEndereco,
    instituicaoTelefone: estagiario.instituicaoTelefone,
    instituicaoReitor: estagiario.instituicaoReitor,
    respLegalNome: estagiario.respLegalNome,
    respLegalCpf: estagiario.respLegalCpf,
    respLegalTelefone: estagiario.respLegalTelefone,
    empresaFilialId: estagiario.empresaFilialId,
    createdAt: estagiario.createdAt,
    updatedAt: estagiario.updatedAt,
  };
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
    res.status(429).json({ error: 'Muitas tentativas. Tente novamente mais tarde.' });
    return;
  }

  const token = typeof req.query.t === 'string' ? req.query.t.trim() : '';
  if (!token) {
    res.status(400).json({ error: 'Token ausente.' });
    return;
  }

  const payload = verifyFormLink(token);
  if (!payload) {
    res.status(401).json({ error: 'Link inválido ou expirado.' });
    return;
  }

  const expectedCliente =
    typeof req.query.clienteId === 'string' ? req.query.clienteId.trim() : '';
  const expectedEstagiario =
    typeof req.query.estagiarioId === 'string'
      ? req.query.estagiarioId.trim()
      : '';
  if (expectedCliente && expectedCliente !== payload.c) {
    res.status(401).json({ error: 'Link inválido ou expirado.' });
    return;
  }
  if (expectedEstagiario && !payload.e) {
    res.status(401).json({ error: 'Link inválido ou expirado.' });
    return;
  }
  if (expectedEstagiario && payload.e && expectedEstagiario !== payload.e) {
    res.status(401).json({ error: 'Link inválido ou expirado.' });
    return;
  }

  try {
    const clienteRaw = await getFirestoreDocument('clientes', payload.c);
    if (!clienteRaw) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }
    const cliente = toPublicClientView(clienteRaw as unknown as Cliente);

    let estagiario: Estagiario | null = null;
    let linkedToCliente = false;
    let freshEstagiario = false;
    if (payload.e) {
      const estRaw = await getFirestoreDocument('estagiarios', payload.e);
      if (!estRaw) {
        res.status(404).json({ error: 'Estagiário não encontrado.' });
        return;
      }
      estagiario = toPublicEstagiario(estRaw as unknown as Estagiario);
      const linkedIds = Array.isArray(clienteRaw.estagiariosVinculados)
        ? (clienteRaw.estagiariosVinculados as string[])
        : [];
      linkedToCliente = linkedIds.includes(payload.e);
      freshEstagiario = isFreshContractLinkEstagiario(estagiario);
      if (payload.typ === 'contrato' && !freshEstagiario && !linkedToCliente) {
        res.status(403).json({ error: 'Link inválido ou expirado.' });
        return;
      }
    }

    res.status(200).json({
      ok: true,
      typ: payload.typ,
      clienteId: payload.c,
      ...(payload.e ? { estagiarioId: payload.e } : {}),
      ...(payload.f ? { filialId: payload.f } : {}),
      cliente,
      estagiario,
      linkedToCliente,
      freshEstagiario,
    });
  } catch (error) {
    console.error('form-link resolve failed:', error);
    res.status(503).json({ error: formLinkFailureMessage(error, 'validar o link', 'Não foi possível validar o link.') });
  }
}
