import { isPanelAdminEmail } from '../constants/admin';
import { auth } from './firebase';

/** Defense-in-depth for panel-only Firestore helpers (Rules remain the real boundary). */
export function assertPanelUser(
  message = 'Acesso restrito ao painel administrativo.'
): void {
  const user = auth.currentUser;
  if (!user || !isPanelAdminEmail(user.email)) {
    throw new Error(message);
  }
}
