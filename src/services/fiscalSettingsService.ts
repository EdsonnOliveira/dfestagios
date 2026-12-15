import {
  doc,
  getDoc,
  runTransaction,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { assertPanelUser } from '../lib/panelAuth';
import { FiscalAmbiente, FiscalSettings } from '../types/fisqal';
import {
  DEFAULT_NFSE_CODIGO_NBS,
  DEFAULT_NFSE_SERVICO_CODE,
  DEFAULT_OP_SIMP_NAC,
  DEFAULT_REG_AP_TRIB_SN,
} from '../constants/nfseServicos';

const SETTINGS_DOC_ID = 'df-estagios';

const DEFAULT_SETTINGS: Omit<FiscalSettings, 'id' | 'updatedAt'> = {
  companyId: '',
  cnpjPrestador: '',
  codigoMunicipioEmissor: '',
  inscricaoMunicipalPrestador: '',
  defaultCodigoServico: DEFAULT_NFSE_SERVICO_CODE,
  defaultCodigoNbs: DEFAULT_NFSE_CODIGO_NBS,
  opSimpNac: DEFAULT_OP_SIMP_NAC,
  regApTribSN: DEFAULT_REG_AP_TRIB_SN,
  serieDps: '900',
  nextNumeroDps: 1,
  fiscalAmbiente: 'producao',
};

function mapDoc(data: Record<string, unknown>): FiscalSettings {
  const updatedAtRaw = data.updatedAt;
  let updatedAt = new Date();
  if (
    updatedAtRaw &&
    typeof updatedAtRaw === 'object' &&
    'toDate' in updatedAtRaw &&
    typeof (updatedAtRaw as { toDate: () => Date }).toDate === 'function'
  ) {
    updatedAt = (updatedAtRaw as { toDate: () => Date }).toDate();
  }
  return {
    id: SETTINGS_DOC_ID,
    companyId: String(data.companyId ?? ''),
    cnpjPrestador: String(data.cnpjPrestador ?? ''),
    codigoMunicipioEmissor: String(data.codigoMunicipioEmissor ?? ''),
    inscricaoMunicipalPrestador: data.inscricaoMunicipalPrestador
      ? String(data.inscricaoMunicipalPrestador)
      : undefined,
    defaultCodigoServico: String(
      data.defaultCodigoServico ?? DEFAULT_SETTINGS.defaultCodigoServico
    ),
    defaultCodigoNbs: onlyDigits(
      String(data.defaultCodigoNbs ?? DEFAULT_SETTINGS.defaultCodigoNbs)
    ).slice(0, 9) || DEFAULT_SETTINGS.defaultCodigoNbs,
    opSimpNac: String(data.opSimpNac ?? DEFAULT_SETTINGS.opSimpNac),
    regApTribSN: String(data.regApTribSN ?? DEFAULT_SETTINGS.regApTribSN),
    serieDps: normalizeSerieDpsForApi(
      String(data.serieDps ?? DEFAULT_SETTINGS.serieDps)
    ),
    nextNumeroDps: Number(data.nextNumeroDps ?? DEFAULT_SETTINGS.nextNumeroDps),
    fiscalAmbiente: (data.fiscalAmbiente as FiscalAmbiente) ?? 'producao',
    updatedAt,
  };
}

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/** Série válida para emissão via API/webservice (aplicativo próprio): 1–49999. */
export function normalizeSerieDpsForApi(serieDps: string): string {
  const digits = onlyDigits(serieDps);
  const n = Number.parseInt(digits || '0', 10);
  if (!Number.isFinite(n) || n < 1 || n > 49999) {
    return DEFAULT_SETTINGS.serieDps;
  }
  return String(n);
}

export function buildIdDps(
  codigoMunicipioEmissor: string,
  cnpjPrestador: string,
  serieDps: string,
  numeroDps: number
): string {
  const municipio = onlyDigits(codigoMunicipioEmissor).padStart(7, '0');
  const tipoInscricao = '2';
  const cnpj = onlyDigits(cnpjPrestador).padStart(14, '0');
  const serie = normalizeSerieDpsForApi(serieDps).padStart(5, '0');
  const numero = String(numeroDps).padStart(15, '0');
  return `DPS${municipio}${tipoInscricao}${cnpj}${serie}${numero}`;
}

export const fiscalSettingsService = {
  async get(): Promise<FiscalSettings> {
    await assertPanelUser();
    const ref = doc(db, 'fiscalSettings', SETTINGS_DOC_ID);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return {
        id: SETTINGS_DOC_ID,
        ...DEFAULT_SETTINGS,
        updatedAt: new Date(),
      };
    }
    return mapDoc(snap.data() as Record<string, unknown>);
  },

  async save(
    data: Omit<FiscalSettings, 'id' | 'updatedAt' | 'nextNumeroDps'> & {
      nextNumeroDps?: number;
    }
  ): Promise<void> {
    const ref = doc(db, 'fiscalSettings', SETTINGS_DOC_ID);
    const current = await this.get();
    await setDoc(
      ref,
      {
        companyId: data.companyId.trim(),
        cnpjPrestador: onlyDigits(data.cnpjPrestador),
        codigoMunicipioEmissor: onlyDigits(data.codigoMunicipioEmissor),
        inscricaoMunicipalPrestador: data.inscricaoMunicipalPrestador?.trim() || null,
        defaultCodigoServico: data.defaultCodigoServico.trim(),
        defaultCodigoNbs: onlyDigits(data.defaultCodigoNbs).slice(0, 9),
        opSimpNac: data.opSimpNac.trim(),
        regApTribSN: data.regApTribSN.trim(),
        serieDps: normalizeSerieDpsForApi(data.serieDps),
        nextNumeroDps: data.nextNumeroDps ?? current.nextNumeroDps,
        fiscalAmbiente: data.fiscalAmbiente,
        updatedAt: Timestamp.now(),
      },
      { merge: true }
    );
  },

  async reserveNextDps(): Promise<{
    numeroDps: string;
    serieDps: string;
    idDps: string;
    settings: FiscalSettings;
  }> {
    await assertPanelUser();
    const ref = doc(db, 'fiscalSettings', SETTINGS_DOC_ID);
    return runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      const data = snap.exists()
        ? mapDoc(snap.data() as Record<string, unknown>)
        : {
            id: SETTINGS_DOC_ID,
            ...DEFAULT_SETTINGS,
            updatedAt: new Date(),
          };

      const serieDps = normalizeSerieDpsForApi(data.serieDps);
      const numero = data.nextNumeroDps;
      const numeroDps = String(numero);
      const idDps = buildIdDps(
        data.codigoMunicipioEmissor,
        data.cnpjPrestador,
        serieDps,
        numero
      );

      transaction.set(
        ref,
        {
          companyId: data.companyId || DEFAULT_SETTINGS.companyId,
          cnpjPrestador: data.cnpjPrestador || DEFAULT_SETTINGS.cnpjPrestador,
          codigoMunicipioEmissor:
            data.codigoMunicipioEmissor ||
            DEFAULT_SETTINGS.codigoMunicipioEmissor,
          defaultCodigoServico: data.defaultCodigoServico,
          defaultCodigoNbs: data.defaultCodigoNbs,
          opSimpNac: data.opSimpNac,
          regApTribSN: data.regApTribSN,
          serieDps,
          nextNumeroDps: numero + 1,
          fiscalAmbiente: data.fiscalAmbiente,
          inscricaoMunicipalPrestador: data.inscricaoMunicipalPrestador ?? null,
          updatedAt: Timestamp.now(),
        },
        { merge: true }
      );

      return {
        numeroDps,
        serieDps,
        idDps,
        settings: { ...data, serieDps, nextNumeroDps: numero + 1 },
      };
    });
  },

  isComplete(settings: FiscalSettings): boolean {
    return (
      settings.companyId.trim().length > 0 &&
      onlyDigits(settings.cnpjPrestador).length === 14 &&
      onlyDigits(settings.codigoMunicipioEmissor).length === 7 &&
      settings.defaultCodigoServico.trim().length > 0 &&
      onlyDigits(settings.defaultCodigoNbs).length === 9 &&
      settings.opSimpNac.trim().length > 0 &&
      settings.regApTribSN.trim().length > 0 &&
      settings.serieDps.trim().length > 0
    );
  },
};
