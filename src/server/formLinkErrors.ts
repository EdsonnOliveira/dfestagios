import {
  classifyFirestoreFailure,
  FirestoreRequestError,
  GoogleAuthError,
} from './firebaseAdmin';

export function formLinkFailureMessage(
  error: unknown,
  action: string,
  fallback: string
): string {
  const { kind, code } = classifyFirestoreFailure(error);
  const known =
    error instanceof FirestoreRequestError ||
    error instanceof GoogleAuthError ||
    code === 'missing_service_account' ||
    code === 'missing_form_link_secret';
  if (!known) return fallback;
  if (kind === 'quota') {
    return `Não foi possível ${action}: o limite de uso do banco de dados foi atingido. Tente novamente mais tarde.`;
  }
  if (kind === 'denied') {
    return `Não foi possível ${action}: o servidor não tem permissão para acessar o banco de dados. Avise a DF Estágios.`;
  }
  if (kind === 'config') {
    return `Não foi possível ${action}: o servidor não está configurado corretamente. Avise a DF Estágios.`;
  }
  return `Não foi possível ${action}: o banco de dados está temporariamente indisponível. Tente novamente mais tarde.`;
}
