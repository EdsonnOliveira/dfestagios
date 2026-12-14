import { isPanelAdminEmail } from '../constants/admin';

/** Server-side panel gate — only the configured admin email. */
export function isPanelAdminAccess(email: string | null | undefined): boolean {
  return isPanelAdminEmail(email);
}
