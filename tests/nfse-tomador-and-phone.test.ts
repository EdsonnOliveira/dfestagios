import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEmitNfsePayload, parseEnderecoCliente } from '../src/lib/nfseEmit';
import { formatPhoneBr, normalizeBrPhoneDigits } from '../src/lib/phoneMask';
import type { Cliente } from '../src/types/firebase';
import type { FiscalSettings } from '../src/types/fisqal';

const settings = {
  id: 'df-estagios',
  companyId: 'ebcfb8fc-85af-4593-960c-d5f8fc80066f',
  cnpjPrestador: '57671319000166',
  codigoMunicipioEmissor: '5300108',
  defaultCodigoServico: '080201',
  defaultCodigoNbs: '122052000',
  opSimpNac: '3',
  regApTribSN: '1',
  serieDps: '900',
  nextNumeroDps: 29,
  fiscalAmbiente: 'producao',
  updatedAt: new Date(),
} as FiscalSettings;

function cliente(over: Partial<Cliente> = {}): Cliente {
  return {
    id: 'cli',
    cnpj: '33.031.636/0001-50',
    razaoSocial: 'PANTOE COMERCIO LTDA',
    nomeFantasia: 'ITAJUBA',
    telefone: '(61) 3581-8333',
    email: 'a@b.com',
    cidade: 'BRASILIA',
    bairro: 'CEILANDIA NORTE',
    cep: '72225-198',
    endereco: 'QNN 19 CONJUNTO H LOTE, nº 46',
    uf: 'DF',
    responsavel: 'X',
    dataVencimento: '10',
    valor: '240,00',
    status: 'ativo',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  };
}

function build(c: Cliente, ibge?: string) {
  return buildEmitNfsePayload(settings, c, {
    dataCompetencia: '2026-12-01',
    valorServico: 240,
    codigoServico: '080201',
    discriminacao: 'x',
    numeroDps: '29',
    serieDps: '900',
    idDps: 'DPS',
    companyId: settings.companyId,
    tomadorCodigoMunicipioIbge: ibge,
  });
}

test('parseEnderecoCliente separa logradouro, número e complemento', () => {
  assert.deepEqual(parseEnderecoCliente('QNN 19 CONJUNTO H LOTE, nº 46'), {
    logradouro: 'QNN 19 CONJUNTO H LOTE', numero: '46', complemento: '',
  });
  assert.deepEqual(parseEnderecoCliente('RUA A, nº 10, SALA 2'), {
    logradouro: 'RUA A', numero: '10', complemento: 'SALA 2',
  });
  assert.equal(parseEnderecoCliente('RUA SEM NUMERO').numero, 'S/N');
});

test('tomador Brasília envia endereço completo', () => {
  assert.deepEqual(build(cliente()).tomador.endereco, {
    logradouro: 'QNN 19 CONJUNTO H LOTE',
    numero: '46',
    bairro: 'CEILANDIA NORTE',
    codigoMunicipio: '5300108',
    uf: 'DF',
    cep: '72225198',
  });
});

test('tomador fora de Brasília usa o IBGE informado; sem IBGE omite o endereço', () => {
  const c = cliente({ cidade: 'GOIANIA', uf: 'GO' });
  assert.equal(build(c, '5208707').tomador.endereco?.codigoMunicipio, '5208707');
  assert.equal('endereco' in build(c).tomador, false);
});

test('endereço incompleto é omitido', () => {
  assert.equal('endereco' in build(cliente({ cep: '' })).tomador, false);
  assert.equal('endereco' in build(cliente({ bairro: '' })).tomador, false);
});

test('máscara de telefone: fixo e celular', () => {
  assert.equal(formatPhoneBr('6135818333'), '(61) 3581-8333');
  assert.equal(formatPhoneBr('61999998888'), '(61) 99999-8888');
  assert.equal(formatPhoneBr('(61) 35818-333'), '(61) 3581-8333');
  assert.equal(formatPhoneBr(''), '');
});

test('Receita sem o 9: celular antigo ganha o 9, fixo não', () => {
  assert.equal(normalizeBrPhoneDigits('6199998888'), '61999998888');
  assert.equal(normalizeBrPhoneDigits('6135818333'), '6135818333');
  assert.equal(normalizeBrPhoneDigits('61999998888'), '61999998888');
});

test('Simples Nacional ME/EPP envia percentualTotalTributosSimplesNacional = 6', () => {
  assert.equal(build(cliente()).valores.percentualTotalTributosSimplesNacional, 6);
  const outro = buildEmitNfsePayload({ ...settings, opSimpNac: '1' } as FiscalSettings, cliente(), {
    dataCompetencia: '2026-12-01', valorServico: 240, codigoServico: '080201', discriminacao: 'x',
    numeroDps: '29', serieDps: '900', idDps: 'DPS', companyId: settings.companyId,
  });
  assert.equal('percentualTotalTributosSimplesNacional' in outro.valores, false);
});
