import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractNfsePdfUrl } from '../src/services/fisqalService';
import {
  extractPdfUrlFromBody,
  isAllowedPdfUrl,
} from '../supabase/functions/nfse-email/pdfUrl';

const SIGNED =
  'https://mopkhlbdwetiisekbiei.supabase.co/storage/v1/object/sign/nfse-documents/company/danfse-gerado.pdf?token=abc.def';

test('extractNfsePdfUrl aceita JSON { url } do Fisqal', () => {
  assert.equal(extractNfsePdfUrl({ url: SIGNED }), SIGNED);
  assert.equal(extractNfsePdfUrl({ pdfUrl: SIGNED }), SIGNED);
});

test('extractNfsePdfUrl aceita URL em texto e remove espaços', () => {
  assert.equal(extractNfsePdfUrl(`  ${SIGNED}\n`), SIGNED);
  assert.equal(
    extractNfsePdfUrl('http://localhost:3000/danfse.pdf'),
    'http://localhost:3000/danfse.pdf'
  );
});

test('extractNfsePdfUrl rejeita respostas inválidas ou vazias', () => {
  for (const bad of [
    null,
    undefined,
    '',
    '   ',
    {},
    { url: '' },
    { url: 123 },
    [],
    'javascript:alert(1)',
    '[object Object]',
    '/relative/path.pdf',
    { url: 'ftp://example.com/a.pdf' },
  ]) {
    assert.throws(() => extractNfsePdfUrl(bad), /PDF da NFS-e/, JSON.stringify(bad));
  }
});

test('isAllowedPdfUrl aceita hosts do Fisqal e storage assinado do bucket nfse-documents', () => {
  assert.equal(isAllowedPdfUrl('https://api.fisqal.com.br/v1/nfse/x/pdf'), true);
  assert.equal(isAllowedPdfUrl('https://cdn.fisqal.com.br/danfse.pdf'), true);
  assert.equal(isAllowedPdfUrl(SIGNED), true);
});

test('isAllowedPdfUrl rejeita http, outros buckets, hosts arbitrários e SSRF', () => {
  for (const bad of [
    SIGNED.replace('https://', 'http://'),
    'http://api.fisqal.com.br/danfse.pdf',
    'https://mopkhlbdwetiisekbiei.supabase.co/storage/v1/object/sign/outro-bucket/a.pdf',
    'https://mopkhlbdwetiisekbiei.supabase.co/storage/v1/object/public/nfse-documents/a.pdf',
    'https://mopkhlbdwetiisekbiei.supabase.co/storage/v1/object/sign/nfse-documents/',
    'https://supabase.co/storage/v1/object/sign/nfse-documents/a.pdf',
    'https://evilsupabase.co/storage/v1/object/sign/nfse-documents/a.pdf',
    'https://x.supabase.co.evil.com/storage/v1/object/sign/nfse-documents/a.pdf',
    'https://fisqal.com.br.evil.com/a.pdf',
    'https://example.com/a.pdf',
    'https://127.0.0.1/storage/v1/object/sign/nfse-documents/a.pdf',
    'https://169.254.169.254/latest/meta-data',
    'https://user:pass@mopkhlbdwetiisekbiei.supabase.co/storage/v1/object/sign/nfse-documents/a.pdf',
    'https://mopkhlbdwetiisekbiei.supabase.co:8443/storage/v1/object/sign/nfse-documents/a.pdf',
    'file:///etc/passwd',
    'not a url',
    '',
  ]) {
    assert.equal(isAllowedPdfUrl(bad), false, bad);
  }
});

test('extractPdfUrlFromBody lê JSON { url } e URL em texto', () => {
  assert.equal(extractPdfUrlFromBody(JSON.stringify({ url: SIGNED })), SIGNED);
  assert.equal(extractPdfUrlFromBody(JSON.stringify({ pdfUrl: SIGNED })), SIGNED);
  assert.equal(extractPdfUrlFromBody(`${SIGNED}\n`), SIGNED);
  assert.equal(extractPdfUrlFromBody(''), null);
  assert.equal(extractPdfUrlFromBody('{}'), null);
});
