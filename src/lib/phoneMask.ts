/**
 * Telefones BR: fixo = (XX) XXXX-XXXX (10 dígitos), celular = (XX) 9XXXX-XXXX (11 dígitos).
 */

/**
 * Receita/BrasilAPI costumam devolver celular antigo sem o 9 (DDD + 8 dígitos começando em 6-9).
 * Fixos começam em 2-5, então só nesses casos o 9 é inserido.
 */
export function normalizeBrPhoneDigits(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10 && /[6-9]/.test(digits[2])) {
    return `${digits.slice(0, 2)}9${digits.slice(2)}`;
  }
  return digits.slice(0, 11);
}

export function formatPhoneBr(value: string): string {
  const n = value.replace(/\D/g, '').slice(0, 11);
  if (n.length === 0) return '';
  if (n.length <= 2) return `(${n}`;
  if (n.length <= 6) return `(${n.slice(0, 2)}) ${n.slice(2)}`;
  if (n.length <= 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
}
