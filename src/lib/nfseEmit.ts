import { Cliente } from '../types/firebase';
import { CreateNfseDpsDto, FiscalSettings } from '../types/fisqal';
import { onlyDigits } from '../services/fiscalSettingsService';

export const NFSE_DISCRIMINACAO_PADRAO =
  'Prestação de serviços de agenciamento de estagiário, conforme Lei nº 11.788/2008, incluindo o recrutamento, triagem, encaminhamento e acompanhamento do estudante junto à empresa concedente do estágio.';

export function parseValorServico(value: string | undefined): number {
  if (!value?.trim()) return 0;
  const normalized = value.replace(/\./g, '').replace(',', '.');
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getDefaultCompetencia(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

export function competenciaFromVencimento(dataVencimento: Date | string): string {
  const date =
    dataVencimento instanceof Date
      ? dataVencimento
      : new Date(dataVencimento);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Data de vencimento inválida para competência da NFS-e');
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

export function buildEmitNfsePayload(
  settings: FiscalSettings,
  cliente: Cliente,
  input: {
    dataCompetencia: string;
    valorServico: number;
    codigoServico: string;
    discriminacao: string;
    numeroDps: string;
    serieDps: string;
    idDps: string;
    companyId: string;
  }
): CreateNfseDpsDto {
  const codigoNbs = onlyDigits(settings.defaultCodigoNbs).slice(0, 9);
  return {
    companyId: input.companyId,
    idDps: input.idDps,
    serieDps: input.serieDps,
    numeroDps: input.numeroDps,
    codigoMunicipioEmissor: onlyDigits(settings.codigoMunicipioEmissor),
    tipoInscricaoPrestador: '2',
    inscricaoFederalPrestador: onlyDigits(settings.cnpjPrestador),
    ...(settings.inscricaoMunicipalPrestador?.trim()
      ? {
          inscricaoMunicipalPrestador: settings.inscricaoMunicipalPrestador.trim(),
        }
      : {}),
    dataCompetencia: input.dataCompetencia,
    opSimpNac: settings.opSimpNac.trim(),
    regApTribSN: settings.regApTribSN.trim(),
    tomador: {
      tipoInscricao: '2',
      inscricaoFederal: onlyDigits(cliente.cnpj),
      razaoSocial: cliente.razaoSocial,
      // Fisqal rejeita tomador.email vazio (mínimo 1 caractere); omitir quando não houver e-mail.
      ...(typeof cliente.email === 'string' && cliente.email.trim()
        ? { email: cliente.email.trim() }
        : {}),
    },
    servico: {
      codigoServico: input.codigoServico,
      municipioIncidencia: onlyDigits(settings.codigoMunicipioEmissor),
      discriminacao: input.discriminacao,
      ...(codigoNbs.length === 9 ? { codigoNbs } : {}),
    },
    valores: {
      valorServico: input.valorServico,
    },
  };
}

export function nfseStatusLabel(status: string): string {
  switch (status) {
    case 'pending':
      return 'Processando';
    case 'authorized':
      return 'Autorizada';
    case 'rejected':
      return 'Rejeitada';
    case 'cancelled':
      return 'Cancelada';
    case 'cancel_pending':
      return 'Cancelamento pendente';
    default:
      return status;
  }
}

export function nfseStatusClass(status: string): string {
  switch (status) {
    case 'authorized':
      return 'bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-200';
    case 'pending':
    case 'cancel_pending':
      return 'bg-yellow-100 dark:bg-yellow-900 text-yellow-800 dark:text-yellow-200';
    case 'rejected':
      return 'bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-200';
    case 'cancelled':
      return 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300';
    default:
      return 'bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200';
  }
}
