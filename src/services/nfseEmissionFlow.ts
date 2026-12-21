import { Cliente } from '../types/firebase';
import { NfseEmailStatus, NfseEmission, NfseOrigem } from '../types/fisqal';
import {
  buildEmitNfsePayload,
  competenciaFromVencimento,
  NFSE_DISCRIMINACAO_PADRAO,
  resolveTomadorCodigoMunicipio,
} from '../lib/nfseEmit';
import { fetchIbgeByCep } from './viaCepService';
import { fisqalService } from './fisqalService';
import { fiscalSettingsService } from './fiscalSettingsService';
import { Mensalidade } from './mensalidadesService';
import { nfseService } from './nfseService';

/** IBGE do município do tomador; consulta o CEP só quando não for Brasília. */
export async function resolveTomadorIbge(cliente: Cliente): Promise<string | undefined> {
  if (resolveTomadorCodigoMunicipio(cliente)) return undefined;
  const ibge = await fetchIbgeByCep((cliente.cep ?? '').replace(/\D/g, ''));
  return ibge || undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

export async function sendNfseEmailIfNeeded(
  emission: NfseEmission,
  clienteEmail?: string
): Promise<NfseEmission> {
  if (!emission.id) return emission;
  if (emission.status !== 'authorized') return emission;
  if (emission.emailStatus === 'sent' || emission.emailStatus === 'skipped') {
    return emission;
  }
  const to = clienteEmail?.trim();
  if (!to) {
    await nfseService.updateEmailStatus(emission.id, 'skipped');
    return { ...emission, emailStatus: 'skipped' };
  }
  try {
    await fisqalService.sendNfseEmail({
      to,
      dpsId: emission.dpsId,
    });
    await nfseService.updateEmailStatus(emission.id, 'sent');
    return { ...emission, emailStatus: 'sent' };
  } catch {
    await nfseService.updateEmailStatus(emission.id, 'failed');
    return { ...emission, emailStatus: 'failed' };
  }
}

export async function emitNfseForMensalidade(params: {
  cliente: Cliente;
  mensalidade: Mensalidade;
  origem: NfseOrigem;
  waitAndEmail?: boolean;
}): Promise<{
  skipped: boolean;
  reason?: string;
  emissionId?: string;
  dpsId?: string;
  status?: string;
  emailStatus?: NfseEmailStatus;
}> {
  const { cliente, mensalidade, origem, waitAndEmail = true } = params;

  if (!cliente.id) {
    return { skipped: true, reason: 'Cliente sem id' };
  }

  if (origem === 'auto_pago' && cliente.exigeNotaFiscal !== true) {
    return { skipped: true, reason: 'Cliente sem exigência de NF' };
  }

  const existing = await nfseService.getActiveByMensalidadeId(mensalidade.id);
  if (existing) {
    return {
      skipped: true,
      reason: 'Já existe NFS-e para esta parcela',
      emissionId: existing.id,
      dpsId: existing.dpsId,
      status: existing.status,
      emailStatus: existing.emailStatus,
    };
  }

  const settings = await fiscalSettingsService.get();
  if (!fiscalSettingsService.isComplete(settings)) {
    throw new Error(
      'Configure os dados fiscais em Configurações (inclui Company ID Fisqal)'
    );
  }

  const companyId = settings.companyId.trim();
  const certificates = await fisqalService.listCertificates(companyId);
  const hasActiveCert = certificates.some((c) => c.status === 'active');
  if (!hasActiveCert) {
    throw new Error('Cadastre um certificado digital ativo em Configurações');
  }

  const cobertura = await fisqalService.getMunicipioCobertura(
    settings.codigoMunicipioEmissor,
    settings.fiscalAmbiente
  );
  if (!cobertura.podeEmitir) {
    throw new Error('Município emissor sem cobertura para emissão NFS-e');
  }

  const valorServico = Number(mensalidade.valor);
  if (!Number.isFinite(valorServico) || valorServico <= 0) {
    throw new Error('Valor da parcela inválido para emissão de NFS-e');
  }

  const dataCompetencia = competenciaFromVencimento(mensalidade.dataVencimento);
  const reserved = await fiscalSettingsService.reserveNextDps();
  const payload = buildEmitNfsePayload(settings, cliente, {
    dataCompetencia,
    valorServico,
    codigoServico: settings.defaultCodigoServico.trim(),
    discriminacao: NFSE_DISCRIMINACAO_PADRAO,
    numeroDps: reserved.numeroDps,
    serieDps: reserved.serieDps,
    idDps: reserved.idDps,
    companyId,
    tomadorCodigoMunicipioIbge: await resolveTomadorIbge(cliente),
  });

  const idempotencyKey = `nfse-mensalidade-${mensalidade.id}`;
  const result = await fisqalService.emitNfse(payload, idempotencyKey);
  const saved = await nfseService.createForMensalidade(mensalidade.id, {
    clienteId: cliente.id,
    mensalidadeId: mensalidade.id,
    origem,
    emailStatus: 'pending',
    dpsId: result.dpsId,
    status: result.status,
    numeroDps: reserved.numeroDps,
    serieDps: reserved.serieDps,
    dataCompetencia,
    valorServico,
    discriminacao: NFSE_DISCRIMINACAO_PADRAO,
  });

  const emissionId = saved.id;
  let status = saved.created
    ? result.status
    : (saved.existing?.status ?? result.status);
  let emailStatus: NfseEmailStatus | undefined = saved.created
    ? 'pending'
    : saved.existing?.emailStatus;

  if (waitAndEmail) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await sleep(2500);
      const timeline = await fisqalService.getNfseStatus(result.dpsId);
      status = timeline.status;
      await nfseService.updateStatus(
        emissionId,
        timeline.status,
        timeline.chaveAcesso
      );
      if (timeline.status === 'authorized') {
        const emailed = await sendNfseEmailIfNeeded(
          {
            id: emissionId,
            clienteId: cliente.id,
            mensalidadeId: mensalidade.id,
            origem,
            emailStatus: emailStatus === 'sent' ? 'sent' : 'pending',
            dpsId: result.dpsId,
            status: timeline.status,
            numeroDps: reserved.numeroDps,
            serieDps: reserved.serieDps,
            dataCompetencia,
            valorServico,
            discriminacao: NFSE_DISCRIMINACAO_PADRAO,
            chaveAcesso: timeline.chaveAcesso,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          cliente.email
        );
        emailStatus = emailed.emailStatus;
        break;
      }
      if (timeline.status === 'rejected' || timeline.status === 'cancelled') {
        break;
      }
    }
  }

  return {
    skipped: false,
    emissionId,
    dpsId: result.dpsId,
    status,
    emailStatus,
  };
}
