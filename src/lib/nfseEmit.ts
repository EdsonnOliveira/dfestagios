import { Cliente } from '../types/firebase';
import {
  CreateNfseDpsDto,
  FiscalSettings,
  NfseTomadorEnderecoDto,
} from '../types/fisqal';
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

const CODIGO_IBGE_BRASILIA = '5300108';

/** Alíquota aproximada do Simples Nacional (%) exibida na NFS-e (ME/EPP, opSimpNac=3). */
export const PERCENTUAL_TOTAL_TRIBUTOS_SN = 6;

function normalizeText(value: string | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

/**
 * O cadastro guarda o endereço como "LOGRADOURO, nº 46, complemento" (ver brasilApiCnpj).
 * Sem "nº" informado, usa "S/N" porque o Fisqal exige o número.
 */
export function parseEnderecoCliente(endereco: string | undefined): {
  logradouro: string;
  numero: string;
  complemento: string;
} {
  const parts = (endereco ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { logradouro: '', numero: 'S/N', complemento: '' };
  const [logradouro, ...rest] = parts;
  const numeroIndex = rest.findIndex((part) => /^n[º°o]?\.?\s*\S+/i.test(part));
  if (numeroIndex === -1) {
    return { logradouro, numero: 'S/N', complemento: rest.join(', ') };
  }
  const numero = rest[numeroIndex].replace(/^n[º°o]?\.?\s*/i, '').trim() || 'S/N';
  const complemento = rest.filter((_, index) => index !== numeroIndex).join(', ');
  return { logradouro, numero, complemento };
}

/** Código IBGE do tomador: Brasília é resolvido localmente; demais cidades vêm de `codigoMunicipioIbge`. */
export function resolveTomadorCodigoMunicipio(
  cliente: Cliente,
  codigoMunicipioIbge?: string
): string {
  const informado = onlyDigits(codigoMunicipioIbge ?? '');
  if (informado.length === 7) return informado;
  const uf = normalizeText(cliente.uf);
  if (normalizeText(cliente.cidade) === 'BRASILIA' && (!uf || uf === 'DF')) {
    return CODIGO_IBGE_BRASILIA;
  }
  return '';
}

export function buildTomadorEndereco(
  cliente: Cliente,
  codigoMunicipioIbge?: string
): NfseTomadorEnderecoDto | undefined {
  const { logradouro, numero, complemento } = parseEnderecoCliente(cliente.endereco);
  const bairro = cliente.bairro?.trim() ?? '';
  const cep = onlyDigits(cliente.cep ?? '');
  const codigoMunicipio = resolveTomadorCodigoMunicipio(cliente, codigoMunicipioIbge);
  const uf =
    normalizeText(cliente.uf) ||
    (codigoMunicipio === CODIGO_IBGE_BRASILIA ? 'DF' : '');
  // Fisqal exige todos esses campos quando `endereco` é enviado; incompleto é omitido.
  if (!logradouro || !bairro || cep.length !== 8 || codigoMunicipio.length !== 7 || uf.length !== 2) {
    return undefined;
  }
  return {
    logradouro,
    numero,
    ...(complemento ? { complemento } : {}),
    bairro,
    codigoMunicipio,
    uf,
    cep,
  };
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
    /** IBGE do município do tomador (7 dígitos), quando não for Brasília. */
    tomadorCodigoMunicipioIbge?: string;
  }
): CreateNfseDpsDto {
  const tomadorEndereco = buildTomadorEndereco(
    cliente,
    input.tomadorCodigoMunicipioIbge
  );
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
      ...(tomadorEndereco ? { endereco: tomadorEndereco } : {}),
    },
    servico: {
      codigoServico: input.codigoServico,
      municipioIncidencia: onlyDigits(settings.codigoMunicipioEmissor),
      discriminacao: input.discriminacao,
      ...(codigoNbs.length === 9 ? { codigoNbs } : {}),
    },
    valores: {
      valorServico: input.valorServico,
      ...(settings.opSimpNac.trim() === '3'
        ? { percentualTotalTributosSimplesNacional: PERCENTUAL_TOTAL_TRIBUTOS_SN }
        : {}),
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
