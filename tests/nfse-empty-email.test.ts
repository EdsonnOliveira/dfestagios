import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEmitNfsePayload } from '../src/lib/nfseEmit';
import { parseResponse } from '../src/services/fisqalService';
import { CreateNfseDpsDto } from '../src/types/fisqal';
import type { Cliente } from '../src/types/firebase';
import type { FiscalSettings } from '../src/types/fisqal';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';

// Validação real do DTO do Fisqal (origin/main de fisqal-api), carregada de uma cópia local fora do repositório.
const FISQAL_SRC = process.env.FISQAL_SRC_DIR ?? '';
const hasFisqalSrc = Boolean(FISQAL_SRC) && existsSync(`${FISQAL_SRC}/src/modules/nfse/dto/create-nfse-dps.dto.ts`);
const fisqalDtoCheck = hasFisqalSrc ? {} : { skip: 'defina FISQAL_SRC_DIR com o código do fisqal-api para validar contra o DTO real' };
const fisqalRequire = createRequire(`${FISQAL_SRC}/package.json`);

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

function cliente(email: unknown): Cliente {
  return {
    id: 'cli-teste',
    cnpj: '57.842.076/0001-81',
    razaoSocial: 'EDSON P. DE OLIVEIRA LTDA',
    nomeFantasia: '',
    telefone: '',
    email: email as string,
    cidade: 'BRASILIA',
    bairro: 'TAGUATINGA NORTE',
    cep: '72120340',
    responsavel: '',
    dataVencimento: '10',
    valor: '240,00',
    status: 'ativo',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function build(email: unknown): CreateNfseDpsDto {
  return buildEmitNfsePayload(settings, cliente(email), {
    dataCompetencia: '2026-11-01',
    valorServico: 240,
    codigoServico: '080201',
    discriminacao: 'Prestação de serviços de agenciamento de estagiário.',
    numeroDps: '29',
    serieDps: '900',
    idDps: 'DPS530010825767131900016600900000000000000029',
    companyId: settings.companyId,
  });
}

async function fisqalValidationErrors(payload: unknown): Promise<string[]> {
  if (!hasFisqalSrc) return [];
  const { plainToInstance } = fisqalRequire('class-transformer');
  const { validate } = fisqalRequire('class-validator');
  fisqalRequire('reflect-metadata');
  const { CreateNfseDpsDto: FisqalCreateNfseDpsDto } = fisqalRequire(`${FISQAL_SRC}/src/modules/nfse/dto/create-nfse-dps.dto.ts`);
  const inst = plainToInstance(FisqalCreateNfseDpsDto, JSON.parse(JSON.stringify(payload)));
  const errs = await validate(inst as object, { whitelist: true, forbidNonWhitelisted: true });
  const out: string[] = [];
  const walk = (list: typeof errs) => {
    for (const e of list) {
      if (e.constraints) out.push(...(Object.values(e.constraints) as string[]));
      if (e.children?.length) walk(e.children as typeof errs);
    }
  };
  walk(errs);
  return out;
}

for (const empty of ['', '   ', undefined, null]) {
  test(`cliente sem e-mail (${JSON.stringify(empty)}): payload omite tomador.email`, () => {
    const payload = build(empty);
    assert.equal('email' in payload.tomador, false);
    assert.equal(JSON.stringify(payload).includes('"email"'), false);
  });

  test(`cliente sem e-mail (${JSON.stringify(empty)}): payload passa no DTO do Fisqal`, fisqalDtoCheck, async () => {
    assert.deepEqual(await fisqalValidationErrors(build(empty)), []);
  });
}

test('cliente com e-mail: envia tomador.email com trim', () => {
  const payload = build('  financeiro@empresa.com.br ');
  assert.equal(payload.tomador.email, 'financeiro@empresa.com.br');
});

test('cliente com e-mail: payload passa no DTO do Fisqal', fisqalDtoCheck, async () => {
  assert.deepEqual(await fisqalValidationErrors(build('  financeiro@empresa.com.br ')), []);
});

test('regressão: e-mail vazio enviado como "" é rejeitado pelo DTO do Fisqal', fisqalDtoCheck, async () => {
  const payload = build('x') as unknown as { tomador: { email?: string } };
  payload.tomador.email = '';
  const errs = await fisqalValidationErrors(payload);
  assert.ok(errs.some((m) => /email/.test(m)), JSON.stringify(errs));
});

test('payload não envia outros campos opcionais vazios', () => {
  const payload = build('') as unknown as Record<string, unknown>;
  assert.equal('inscricaoMunicipalPrestador' in payload, false);
  const tomador = payload.tomador as Record<string, unknown>;
  for (const k of ['endereco', 'inscricaoMunicipal', 'telefone']) assert.equal(k in tomador, false);
});

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('parseResponse com message em lista mostra o motivo real', async () => {
  await assert.rejects(
    parseResponse(jsonResponse({ error: 'Requisição inválida', message: ['email deve ter no mínimo 1 caracteres.'], code: 'VALIDATION_ERROR', statusCode: 400 }, 400)),
    (err: Error) => err.message === 'email deve ter no mínimo 1 caracteres.'
  );
  await assert.rejects(
    parseResponse(jsonResponse({ error: 'Requisição inválida', message: ['a.', '', 'b.'] }, 400)),
    (err: Error) => err.message === 'a.; b.'
  );
});

test('parseResponse mantém message em texto e cai para error quando não há message', async () => {
  await assert.rejects(
    parseResponse(jsonResponse({ error: 'Requisição inválida', message: 'Motivo específico' }, 400)),
    (err: Error) => err.message === 'Motivo específico'
  );
  await assert.rejects(
    parseResponse(jsonResponse({ error: 'Não autorizado' }, 401)),
    (err: Error) => err.message === 'Não autorizado'
  );
  await assert.rejects(
    parseResponse(jsonResponse({ error: 'Requisição inválida', message: [] }, 400)),
    (err: Error) => err.message === 'Requisição inválida'
  );
});

test('parseResponse devolve o corpo quando ok', async () => {
  const out = await parseResponse<{ dpsId: string }>(jsonResponse({ dpsId: 'abc' }, 202));
  assert.equal(out.dpsId, 'abc');
});
