import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { resolveSecret } from '../_shared/secrets.ts';

const FISQAL_BASE = 'https://api.fisqal.com.br';
const PANEL_ADMIN_EMAIL = 'contato.estagiosdf@gmail.com';
const FROM_NAME = 'DF Estágios';
const LOGO_URL = 'https://www.estagiosdf.com.br/logo.png';
const SITE_URL = 'https://www.estagiosdf.com.br';
const BRAND_BLUE = '#004085';
const BRAND_BLUE_DARK = '#002952';
const BRAND_GOLD = '#FFC107';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function verifyFirebaseToken(
  idToken: string,
  firebaseApiKey: string
): Promise<{ email: string } | null> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseApiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { users?: { email?: string }[] };
  const email = data.users?.[0]?.email;
  if (!email) return null;
  return { email };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildEmailHtml(params: {
  clienteNome?: string;
  isTest?: boolean;
}): string {
  const greetingName = params.clienteNome?.trim();
  const greeting = greetingName
    ? `Olá, <strong style="color:${BRAND_BLUE};">${escapeHtml(greetingName)}</strong>!`
    : 'Olá!';
  const testBadge = params.isTest
    ? `<tr><td style="padding:0 32px 16px 32px;"><span style="display:inline-block;background:#FFF3CD;color:#856404;border:1px solid #FFECB5;border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;">E-mail de teste</span></td></tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Nota fiscal — DF Estágios</title>
</head>
<body style="margin:0;padding:0;background:#F3F6FA;font-family:Arial,Helvetica,sans-serif;color:#1F2937;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F6FA;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D9E2EC;">
          <tr>
            <td style="background:linear-gradient(135deg,${BRAND_BLUE} 0%,${BRAND_BLUE_DARK} 100%);padding:28px 32px;text-align:center;">
              <img src="${LOGO_URL}" alt="DF Estágios" width="220" style="display:block;margin:0 auto;max-width:220px;width:100%;height:auto;background:#FFFFFF;border-radius:12px;padding:10px 14px;" />
              <p style="margin:16px 0 0 0;color:${BRAND_GOLD};font-size:13px;letter-spacing:1px;text-transform:uppercase;font-weight:700;">Agência de Integração</p>
            </td>
          </tr>
          <tr>
            <td style="height:4px;background:${BRAND_GOLD};line-height:4px;font-size:0;">&nbsp;</td>
          </tr>
          ${testBadge}
          <tr>
            <td style="padding:28px 32px 8px 32px;">
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;color:${BRAND_BLUE};">Nota fiscal disponível</h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;">${greeting}</p>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;">
                Informamos que a nota fiscal referente à <strong>Taxa Administrativa Mensal</strong> já está disponível e segue anexada a este e-mail.
              </p>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;">
                Agradecemos pela confiança e parceria com a <strong style="color:${BRAND_BLUE};">DF Estágios</strong>!
              </p>
              <p style="margin:0 0 22px 0;font-size:15px;line-height:1.6;">
                Em caso de dúvidas, estamos à disposição.
              </p>
              <p style="margin:0;font-size:15px;line-height:1.6;">
                Atenciosamente,<br />
                <strong style="color:${BRAND_BLUE};">Equipe DF Estágios</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 28px 32px;border-top:1px solid #E5E7EB;background:#F8FAFC;">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#6B7280;">
                DF Estágios — Agência de Integração
              </p>
              <p style="margin:0;font-size:12px;line-height:1.5;color:#6B7280;">
                <a href="mailto:${PANEL_ADMIN_EMAIL}" style="color:${BRAND_BLUE};text-decoration:none;">${PANEL_ADMIN_EMAIL}</a>
                &nbsp;·&nbsp;
                <a href="${SITE_URL}" style="color:${BRAND_BLUE};text-decoration:none;">www.estagiosdf.com.br</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildEmailText(params: {
  clienteNome?: string;
  isTest?: boolean;
}): string {
  const greetingName = params.clienteNome?.trim();
  const greeting = greetingName ? `Olá, ${greetingName}!` : 'Olá!';
  const testLine = params.isTest ? '\n[E-mail de teste]\n' : '';
  return `${testLine}${greeting}

Informamos que a nota fiscal referente à Taxa Administrativa Mensal já está disponível e segue anexada a este e-mail.

Agradecemos pela confiança e parceria com a DF Estágios!

Em caso de dúvidas, estamos à disposição.

Atenciosamente,
Equipe DF Estágios

${PANEL_ADMIN_EMAIL}
${SITE_URL}`;
}

function isAllowedPdfUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'api.fisqal.com.br' ||
        parsed.hostname.endsWith('.fisqal.com.br'))
    );
  } catch {
    return false;
  }
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function bufferToBase64(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function fetchPdfBase64(
  dpsId: string,
  fisqalApiKey: string
): Promise<{ content: string; filename: string } | null> {
  const res = await fetch(`${FISQAL_BASE}/v1/nfse/${dpsId}/pdf`, {
    headers: {
      Authorization: `Bearer ${fisqalApiKey}`,
      'X-API-Key': fisqalApiKey,
    },
  });
  if (!res.ok) return null;
  const contentType = res.headers.get('Content-Type') ?? '';
  if (contentType.includes('application/pdf')) {
    return {
      content: await bufferToBase64(await res.arrayBuffer()),
      filename: `nfse-${dpsId}.pdf`,
    };
  }
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as { url?: string; pdfUrl?: string };
    const pdfUrl = parsed.url || parsed.pdfUrl;
    if (!pdfUrl || !isAllowedPdfUrl(pdfUrl)) return null;
    const pdfRes = await fetch(pdfUrl);
    if (!pdfRes.ok) return null;
    return {
      content: await bufferToBase64(await pdfRes.arrayBuffer()),
      filename: `nfse-${dpsId}.pdf`,
    };
  } catch {
    const candidate = text.trim();
    if (!isAllowedPdfUrl(candidate)) return null;
    const pdfRes = await fetch(candidate);
    if (!pdfRes.ok) return null;
    return {
      content: await bufferToBase64(await pdfRes.arrayBuffer()),
      filename: `nfse-${dpsId}.pdf`,
    };
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const fisqalApiKey = await resolveSecret('FISQAL_API_KEY');
  const firebaseApiKey = await resolveSecret('FIREBASE_WEB_API_KEY');
  const resendApiKey = await resolveSecret('RESEND_API_KEY');
  const fromEmail =
    (await resolveSecret('RESEND_FROM_EMAIL')) || 'contato@estagiosdf.com.br';

  if (!resendApiKey || !firebaseApiKey) {
    return jsonResponse({ error: 'Server configuration incomplete' }, 500);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const idToken = authHeader.slice(7);
  const user = await verifyFirebaseToken(idToken, firebaseApiKey);
  if (!user || user.email !== PANEL_ADMIN_EMAIL) {
    return jsonResponse({ error: 'Forbidden' }, 403);
  }

  try {
    const body = (await req.json()) as {
      to?: string;
      dpsId?: string;
      clienteNome?: string;
      test?: boolean;
    };
    const to = body.to?.trim();
    const dpsId = body.dpsId?.trim();
    const isTest = body.test === true;
    if (!to) {
      return jsonResponse({ error: 'to is required' }, 400);
    }
    if (!isValidEmail(to)) {
      return jsonResponse({ error: 'to must be a valid email' }, 400);
    }
    if (!isTest && !dpsId) {
      return jsonResponse({ error: 'to and dpsId are required' }, 400);
    }

    const attachments: { filename: string; content: string }[] = [];
    if (!isTest) {
      if (!fisqalApiKey) {
        return jsonResponse({ error: 'Server configuration incomplete' }, 500);
      }
      const attachment = await fetchPdfBase64(dpsId as string, fisqalApiKey);
      if (!attachment) {
        return jsonResponse({ error: 'Unable to fetch NFS-e PDF' }, 502);
      }
      attachments.push(attachment);
    }

    const html = buildEmailHtml({
      clienteNome: body.clienteNome,
      isTest,
    });
    const text = buildEmailText({
      clienteNome: body.clienteNome,
      isTest,
    });

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${FROM_NAME} <${fromEmail}>`,
        to: [to],
        subject: isTest
          ? '[Teste] Nota fiscal — Taxa Administrativa Mensal | DF Estágios'
          : 'Nota fiscal — Taxa Administrativa Mensal | DF Estágios',
        html,
        text,
        ...(attachments.length > 0 ? { attachments } : {}),
      }),
    });

    const resendBody = await resendRes.text();
    if (!resendRes.ok) {
      console.error('Resend email failed', resendRes.status);
      return jsonResponse({ error: 'Failed to send email' }, 502);
    }

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(resendBody);
    } catch {
      parsed = { ok: true };
    }

    return jsonResponse({ ok: true, result: parsed });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return jsonResponse({ error: message }, 502);
  }
});
