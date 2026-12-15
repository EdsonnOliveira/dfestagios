import { isPanelAdminEmail } from '../constants/admin';
import { auth } from './firebase';

export async function assertPanelUser(
  message = 'Acesso restrito ao painel administrativo.'
): Promise<void> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || !isPanelAdminEmail(user.email)) {
    throw new Error(message);
  }
}
