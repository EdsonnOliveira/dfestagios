import type { NextApiRequest, NextApiResponse } from 'next';
import { formLinkFailureMessage } from '../../../server/formLinkErrors';
import { getTodayIsoDate } from '../../../lib/relatorioAdministrativo';
import {
  createFirestoreDocument,
  getFirestoreDocument,
  patchFirestoreData,
  queryFirestoreDocuments,
} from '../../../server/firebaseAdmin';
import {
  verifyDriveUploadProof,
  verifyFormLink,
} from '../../../server/formLinkToken';
import { isSafeDrivePathValue } from '../../../server/supabaseAdmin';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 40;

type RateBucket = { count: number; resetAt: number };
const rateByIp = new Map<string, RateBucket>();

type Ok = {
  ok: true;
  estagiarioId: string;
  vinculacaoId?: string;
  linked: boolean;
};

type Err = { error: string };

const ALLOWED_ESTAGIARIO_KEYS = new Set([
  'nome',
  'nomeSocial',
  'sexo',
  'telefone1',
  'telefone2',
  'dataNascimento',
  'email',
  'cpf',
  'rg',
  'orgaoEmissor',
  'uf',
  'cidade',
  'bairro',
  'cep',
  'endereco',
  'complemento',
  'grauInstrucao',
  'anoEscolar',
  'curso',
  'periodoCurso',
  'matricula',
  'estagioDataInicio',
  'estagioValorBolsa',
  'estagioFuncao',
  'estagioHorarioEntrada',
  'estagioHorarioSaida',
  'instituicaoEnsinoNome',
  'instituicaoEnsinoCnpj',
  'instituicaoCep',
  'instituicaoEndereco',
  'instituicaoTelefone',
  'instituicaoReitor',
  'respLegalNome',
  'respLegalCpf',
  'respLegalTelefone',
  'empresaFilialId',
  'contratoPdfDrivePath',
  'termosDireitosAceite',
]);
// `status` / `authUid` never accepted from client — forced server-side.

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

function isFresh(estagiario: Record<string, unknown>): boolean {
  return (
    !String(estagiario.cpf || '').trim() &&
    !String(estagiario.rg || '').trim() &&
    !String(estagiario.contratoPdfDrivePath || '').trim() &&
    !String(estagiario.estagioDataInicio || '').trim()
  );
}

function pickEstagiarioFields(
  input: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED_ESTAGIARIO_KEYS.has(key)) continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  return out;
}

function normalizePhone(value: unknown): string {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('55')) return digits.slice(2);
  return digits;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Ok | Err>
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!consumeRateLimit(clientIp(req))) {
    res.status(429).json({ error: 'Muitas tentativas. Tente novamente mais tarde.' });
    return;
  }

  const body = (req.body || {}) as {
    token?: string;
    estagiario?: Record<string, unknown>;
    estagiarioId?: string;
    registerContratoLog?: boolean;
    clienteNome?: string;
    contratoPdfDriveProof?: string;
    termosPdfDriveProof?: string;
  };

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const payload = verifyFormLink(token);
  if (!payload || payload.typ !== 'contrato') {
    res.status(401).json({ error: 'Link inválido ou expirado.' });
    return;
  }

  const estagiarioFields = pickEstagiarioFields(
    body.estagiario && typeof body.estagiario === 'object' ? body.estagiario : {}
  );
  if (!String(estagiarioFields.nome || '').trim()) {
    res.status(400).json({ error: 'Dados do estagiário incompletos.' });
    return;
  }

  const contratoProof =
    typeof body.contratoPdfDriveProof === 'string'
      ? body.contratoPdfDriveProof.trim()
      : '';
  const termosProof =
    typeof body.termosPdfDriveProof === 'string'
      ? body.termosPdfDriveProof.trim()
      : '';

  // Path proofs are validated after we load the existing estagiario (reuse OK).
  let pendingContratoPath: string | undefined;
  let pendingTermosPath: string | undefined;

  if (
    estagiarioFields.termosDireitosAceite &&
    typeof estagiarioFields.termosDireitosAceite === 'object'
  ) {
    const termos = {
      ...(estagiarioFields.termosDireitosAceite as Record<string, unknown>),
    };
    if (typeof termos.aceitoEm === 'string') {
      const parsed = new Date(termos.aceitoEm);
      if (!Number.isNaN(parsed.getTime())) termos.aceitoEm = parsed;
    }
    if (typeof termos.pdfDrivePath === 'string' && termos.pdfDrivePath.trim()) {
      const path = termos.pdfDrivePath.trim();
      if (!isSafeDrivePathValue(path) || !path.startsWith('termo/')) {
        res.status(400).json({ error: 'Caminho de arquivo inválido.' });
        return;
      }
      pendingTermosPath = path;
      delete termos.pdfDrivePath;
    }
    estagiarioFields.termosDireitosAceite = termos;
  }
  if (
    typeof estagiarioFields.contratoPdfDrivePath === 'string' &&
    estagiarioFields.contratoPdfDrivePath.trim()
  ) {
    const path = String(estagiarioFields.contratoPdfDrivePath).trim();
    if (!isSafeDrivePathValue(path) || !path.startsWith('contrato/')) {
      res.status(400).json({ error: 'Caminho de arquivo inválido.' });
      return;
    }
    pendingContratoPath = path;
    delete estagiarioFields.contratoPdfDrivePath;
  }
  estagiarioFields.status = 'ativo';
  if (typeof estagiarioFields.cpf === 'string') {
    estagiarioFields.cpf = String(estagiarioFields.cpf).replace(/\D/g, '').slice(0, 11);
  }
  if (typeof estagiarioFields.telefone1 === 'string') {
    estagiarioFields.telefone1 = normalizePhone(estagiarioFields.telefone1);
  }
  if (typeof estagiarioFields.telefone2 === 'string') {
    estagiarioFields.telefone2 = normalizePhone(estagiarioFields.telefone2);
  }
  if (typeof estagiarioFields.email === 'string') {
    estagiarioFields.email = String(estagiarioFields.email).trim().slice(0, 200);
  }

  try {
    const cliente = await getFirestoreDocument('clientes', payload.c);
    if (!cliente) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }

    const clienteFiliais = Array.isArray(cliente.filiais) ? cliente.filiais : [];
    const filialIds = new Set(
      clienteFiliais
        .map((item) =>
          item && typeof item === 'object'
            ? String((item as { id?: unknown }).id || '').trim()
            : ''
        )
        .filter(Boolean)
    );
    if (payload.f) {
      if (!filialIds.has(payload.f)) {
        res.status(400).json({ error: 'Filial inválida para este cliente.' });
        return;
      }
      estagiarioFields.empresaFilialId = payload.f;
    } else if (
      typeof estagiarioFields.empresaFilialId === 'string' &&
      estagiarioFields.empresaFilialId.trim()
    ) {
      const filial = estagiarioFields.empresaFilialId.trim();
      if (filialIds.size > 0 && !filialIds.has(filial)) {
        res.status(400).json({ error: 'Filial inválida para este cliente.' });
        return;
      }
      estagiarioFields.empresaFilialId = filial;
    }

    const linkedIds = Array.isArray(cliente.estagiariosVinculados)
      ? (cliente.estagiariosVinculados as string[])
      : [];

    // Target id comes only from the signed token. Client-supplied estagiarioId
    // without payload.e would allow overwriting arbitrary fresh/linked profiles.
    const bodyEstagiarioId =
      typeof body.estagiarioId === 'string' ? body.estagiarioId.trim() : '';
    if (bodyEstagiarioId && !payload.e) {
      res.status(401).json({ error: 'Link inválido ou expirado.' });
      return;
    }
    if (payload.e && bodyEstagiarioId && bodyEstagiarioId !== payload.e) {
      res.status(401).json({ error: 'Link inválido ou expirado.' });
      return;
    }
    let estagiarioId = payload.e || '';

    const now = new Date();
    let linked = false;
    let vinculacaoId: string | undefined;
    let shouldLog = false;

    const attachVerifiedPaths = (existing: Record<string, unknown> | null) => {
      if (pendingContratoPath) {
        const existingPath = String(existing?.contratoPdfDrivePath || '').trim();
        if (
          pendingContratoPath === existingPath ||
          (contratoProof &&
            verifyDriveUploadProof(token, pendingContratoPath, contratoProof))
        ) {
          estagiarioFields.contratoPdfDrivePath = pendingContratoPath;
        } else {
          return 'Upload de contrato não verificado.';
        }
      }
      if (pendingTermosPath) {
        const existingTermos = existing?.termosDireitosAceite as
          | { pdfDrivePath?: string }
          | undefined;
        const existingPath = String(existingTermos?.pdfDrivePath || '').trim();
        if (
          pendingTermosPath === existingPath ||
          (termosProof &&
            verifyDriveUploadProof(token, pendingTermosPath, termosProof))
        ) {
          const termos = {
            ...((estagiarioFields.termosDireitosAceite as Record<string, unknown>) ||
              {}),
            pdfDrivePath: pendingTermosPath,
          };
          estagiarioFields.termosDireitosAceite = termos;
        } else {
          return 'Upload de termos não verificado.';
        }
      }
      return null;
    };

    if (estagiarioId) {
      const existing = await getFirestoreDocument('estagiarios', estagiarioId);
      if (!existing) {
        res.status(404).json({ error: 'Estagiário não encontrado.' });
        return;
      }
      if (existing.authUid) {
        res.status(403).json({ error: 'Cadastro protegido.' });
        return;
      }
      linked = linkedIds.includes(estagiarioId);
      const fresh = isFresh(existing);
      if (!fresh && !linked) {
        res.status(403).json({ error: 'Link inválido ou expirado.' });
        return;
      }
      const pathError = attachVerifiedPaths(existing);
      if (pathError) {
        res.status(400).json({ error: pathError });
        return;
      }
      await patchFirestoreData('estagiarios', estagiarioId, {
        ...estagiarioFields,
        updatedAt: now,
      });
      if (!linked) {
        vinculacaoId = await createFirestoreDocument('vinculacoes', {
          clienteId: payload.c,
          estagiarioId,
          dataVinculacao: now,
          status: 'ativo',
          createdAt: now,
          updatedAt: now,
        });
        await patchFirestoreData('clientes', payload.c, {
          estagiariosVinculados: [...linkedIds, estagiarioId],
          updatedAt: now,
        });
        linked = true;
        shouldLog = true;
      }
    } else {
      const pathError = attachVerifiedPaths(null);
      if (pathError) {
        res.status(400).json({ error: pathError });
        return;
      }
      estagiarioId = await createFirestoreDocument('estagiarios', {
        ...estagiarioFields,
        status: estagiarioFields.status || 'ativo',
        createdAt: now,
        updatedAt: now,
      });
      vinculacaoId = await createFirestoreDocument('vinculacoes', {
        clienteId: payload.c,
        estagiarioId,
        dataVinculacao: now,
        status: 'ativo',
        createdAt: now,
        updatedAt: now,
      });
      await patchFirestoreData('clientes', payload.c, {
        estagiariosVinculados: [...linkedIds, estagiarioId],
        updatedAt: now,
      });
      linked = true;
      shouldLog = true;
    }

    if (vinculacaoId) {
      const vinculoPatch: Record<string, unknown> = { updatedAt: now };
      if (typeof estagiarioFields.contratoPdfDrivePath === 'string') {
        vinculoPatch.contratoPdfDrivePath = estagiarioFields.contratoPdfDrivePath;
      }
      const termos = estagiarioFields.termosDireitosAceite as
        | { pdfDrivePath?: string }
        | undefined;
      if (termos?.pdfDrivePath) {
        vinculoPatch.termosDireitosPdfDrivePath = termos.pdfDrivePath;
      }
      if (Object.keys(vinculoPatch).length > 1) {
        await patchFirestoreData('vinculacoes', vinculacaoId, vinculoPatch);
      }
    } else if (
      typeof estagiarioFields.contratoPdfDrivePath === 'string' ||
      (estagiarioFields.termosDireitosAceite as { pdfDrivePath?: string } | undefined)
        ?.pdfDrivePath
    ) {
      const links = await queryFirestoreDocuments(
        'vinculacoes',
        'estagiarioId',
        'EQUAL',
        estagiarioId,
        20
      );
      // Never attach PDFs to another client's vinculação for the same estagiário.
      const active = links.find(
        (item) => item.status === 'ativo' && item.clienteId === payload.c
      );
      if (active?.id) {
        vinculacaoId = String(active.id);
        const vinculoPatch: Record<string, unknown> = { updatedAt: now };
        if (typeof estagiarioFields.contratoPdfDrivePath === 'string') {
          vinculoPatch.contratoPdfDrivePath =
            estagiarioFields.contratoPdfDrivePath;
        }
        const termos = estagiarioFields.termosDireitosAceite as
          | { pdfDrivePath?: string }
          | undefined;
        if (termos?.pdfDrivePath) {
          vinculoPatch.termosDireitosPdfDrivePath = termos.pdfDrivePath;
        }
        await patchFirestoreData('vinculacoes', vinculacaoId, vinculoPatch);
      }
    }

    if (shouldLog || body.registerContratoLog) {
      try {
        const dataRegistro = getTodayIsoDate();
        const existingLogs = await queryFirestoreDocuments(
          'relatorioAdministrativoEventos',
          'estagiarioId',
          'EQUAL',
          estagiarioId,
          30
        );
        const dup = existingLogs.find(
          (item) =>
            item.tipo === 'contrato' &&
            item.clienteId === payload.c &&
            item.dataRegistro === dataRegistro
        );
        if (!dup) {
          await createFirestoreDocument('relatorioAdministrativoEventos', {
            tipo: 'contrato',
            dataRegistro,
            clienteId: payload.c,
            clienteNome: String(body.clienteNome || cliente.nomeFantasia || cliente.razaoSocial || '-').trim(),
            estagiarioId,
            estagiarioNome: String(estagiarioFields.nome || '').trim(),
            dataReferencia: String(estagiarioFields.estagioDataInicio || '').trim(),
            createdAt: now,
            updatedAt: now,
          });
        }
      } catch (logError) {
        console.error('commit-contrato log failed:', logError);
      }
    }

    try {
      const candidatos = await queryFirestoreDocuments(
        'entrevistaCandidatos',
        'estagiarioId',
        'EQUAL',
        estagiarioId,
        30
      );
      await Promise.all(
        candidatos.map((candidato) =>
          candidato.id
            ? patchFirestoreData('entrevistaCandidatos', String(candidato.id), {
                status: 'contrato_preenchido',
                updatedAt: now,
              })
            : Promise.resolve()
        )
      );

      const contratoLinks = await queryFirestoreDocuments(
        'clienteContratoLinks',
        'estagiarioId',
        'EQUAL',
        estagiarioId,
        30
      );
      await Promise.all(
        contratoLinks
          .filter((link) => link.clienteId === payload.c)
          .map((link) =>
            link.id
              ? patchFirestoreData('clienteContratoLinks', String(link.id), {
                  status: 'contrato_preenchido',
                  updatedAt: now,
                })
              : Promise.resolve()
          )
      );

      const phone = normalizePhone(estagiarioFields.telefone1);
      if (phone) {
        const byCliente = await queryFirestoreDocuments(
          'clienteContratoLinks',
          'clienteId',
          'EQUAL',
          payload.c,
          100
        );
        for (const link of byCliente) {
          if (!link.id) continue;
          if (normalizePhone(link.telefone) !== phone) continue;
          if (link.estagiarioId === estagiarioId) {
            if (link.status !== 'contrato_preenchido') {
              await patchFirestoreData('clienteContratoLinks', String(link.id), {
                status: 'contrato_preenchido',
                updatedAt: now,
              });
            }
            continue;
          }
          const sibling = await getFirestoreDocument(
            'estagiarios',
            String(link.estagiarioId || '')
          );
          const siblingFilled = Boolean(
            sibling &&
              String(
                (sibling.termosDireitosAceite as { pdfDrivePath?: string } | undefined)
                  ?.pdfDrivePath || sibling.contratoPdfDrivePath || ''
              ).trim()
          );
          if (siblingFilled) {
            await patchFirestoreData('clienteContratoLinks', String(link.id), {
              status: 'contrato_preenchido',
              updatedAt: now,
            });
          }
        }
      }
    } catch (syncError) {
      console.error('commit-contrato sync failed:', syncError);
    }

    res.status(200).json({
      ok: true,
      estagiarioId,
      ...(vinculacaoId ? { vinculacaoId } : {}),
      linked,
    });
  } catch (error) {
    console.error('commit-contrato failed:', error);
    res.status(503).json({ error: formLinkFailureMessage(error, 'salvar o contrato', 'Não foi possível salvar o contrato.') });
  }
}
