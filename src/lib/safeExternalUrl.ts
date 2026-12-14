const WHATSAPP_HOSTS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'chat.whatsapp.com',
  'www.whatsapp.com',
  'whatsapp.com',
]);

/** Allow only http(s) URLs; rejects javascript: and other schemes. */
export function safeHttpUrl(link: string): string | null {
  try {
    const url = new URL(link.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Allow only http(s) WhatsApp invite/chat URLs; rejects javascript: and other hosts. */
export function safeWhatsAppUrl(link: string): string | null {
  try {
    const url = new URL(link.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    if (!WHATSAPP_HOSTS.has(host)) return null;
    return url.toString();
  } catch {
    return null;
  }
}
