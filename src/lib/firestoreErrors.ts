import toast from 'react-hot-toast';

export const FIRESTORE_QUOTA_MESSAGE =
  'O sistema está temporariamente indisponível por limite de uso do banco de dados. Tente novamente mais tarde.';

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return /quota exceeded|resource.?exhausted/i.test(String(error ?? ''));
  }
  const err = error as { code?: string; message?: string };
  const code = String(err.code ?? '');
  const message = String(err.message ?? '');
  return (
    code === 'resource-exhausted' ||
    /quota exceeded|resource.?exhausted/i.test(`${code} ${message}`)
  );
}

/** Shows a clear toast when Firestore quota is exhausted. Returns true if handled. */
export function toastFirestoreQuota(error: unknown): boolean {
  if (!isFirestoreQuotaError(error)) return false;
  toast.error(FIRESTORE_QUOTA_MESSAGE);
  return true;
}
