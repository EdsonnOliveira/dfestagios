import type { NextApiRequest, NextApiResponse } from 'next';
import { createHash, createSign, randomBytes } from 'crypto';
import { normalizeCpf } from '../../lib/studentAuth';

const PROJECT_ID = 'estagiosdf-84d0a';
const SITE_URL = 'https://www.estagiosdf.com.br';
const FROM_NAME = 'DF Estágios';
const PANEL_ADMIN_EMAIL = 'contato.estagiosdf@gmail.com';
const STUDENT_AUTH_DOMAIN = 'alunos.df-estagios.invalid';
const BRAND_BLUE = '#004085';
const BRAND_BLUE_DARK = '#002952';
const BRAND_GOLD = '#FFC107';
const LOGO_URL = `${SITE_URL}/logo.png`;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 10;
const MAX_REQUESTS_PER_CPF = 5;

type ServiceAccount = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

type ApiOk = {
  ok: true;
  message: string;
};

type ApiError = {
  error: string;
};

type RateBucket = {
  count: number;
  resetAt: number;
};

const rateByIp = new Map<string, RateBucket>();
const rateByCpf = new Map<string, RateBucket>();

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function studentAuthEmail(cpfDigits: string): string {
  const hash = createHash('sha256').update(cpfDigits).digest('hex');
  return `${hash}@${STUDENT_AUTH_DOMAIN}`;
}

function profileUpdatedTime(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    try {
      const parsed = (value as { toDate: () => Date }).toDate().getTime();
      return Number.isNaN(parsed) ? 0 : parsed;
    } catch {
      return 0;
    }
  }
  const parsed = new Date(String(value)).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function clientIp(req: NextApiRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function consumeRateLimit(
  store: Map<string, RateBucket>,
  key: string,
  max: number
): boolean {
  const now = Date.now();
  const current = store.get(key);
  if (!current || current.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (current.count >= max) return false;
  current.count += 1;
  return true;
}

function getServiceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ServiceAccount;
    if (!parsed.client_email || !parsed.private_key) return null;
    return {
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
      token_uri: parsed.token_uri,
    };
  } catch {
    return null;
  }
}

function base64Url(input: Buffer | string): string {
  const buffer = typeof input === 'string' ? Buffer.from(input) : input;
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getGoogleAccessToken(
  sa: ServiceAccount,
  scope = 'https://www.googleapis.com/auth/identitytoolkit'
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
      scope,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const jwt = `${unsigned}.${base64Url(signer.sign(sa.private_key))}`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!tokenRes.ok) throw new Error('token');
  const tokenBody = (await tokenRes.json()) as { access_token?: string };
  if (!tokenBody.access_token) throw new Error('token');
  return tokenBody.access_token;
}

async function ensureAuthUser(
  accessToken: string,
  authEmail: string
): Promise<void> {
  const lookup = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: [authEmail] }),
    }
  );
  if (lookup.ok) {
    const body = (await lookup.json()) as { users?: unknown[] };
    if (body.users && body.users.length > 0) return;
  }

  const createRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: authEmail,
        password: randomBytes(24).toString('hex'),
        emailVerified: false,
      }),
    }
  );
  if (!createRes.ok) {
    const err = await createRes.text();
    if (!err.includes('EMAIL_EXISTS')) throw new Error('create-user');
  }
}

async function generateResetUrl(
  accessToken: string,
  authEmail: string
): Promise<string> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:sendOobCode`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requestType: 'PASSWORD_RESET',
        email: authEmail,
        returnOobLink: true,
      }),
    }
  );
  if (!res.ok) throw new Error('oob');
  const body = (await res.json()) as { oobCode?: string; oobLink?: string };
  if (body.oobCode) {
    return `${SITE_URL}/redefinir-senha?oobCode=${encodeURIComponent(body.oobCode)}`;
  }
  if (body.oobLink) {
    try {
      const parsed = new URL(body.oobLink);
      const oobCode = parsed.searchParams.get('oobCode');
      if (oobCode) {
        return `${SITE_URL}/redefinir-senha?oobCode=${encodeURIComponent(oobCode)}`;
      }
    } catch {
      return body.oobLink;
    }
    return body.oobLink;
  }
  throw new Error('oob');
}

function buildEmailHtml(params: { nome?: string; resetUrl: string }): string {
  const greeting = params.nome?.trim()
    ? `Olá, <strong style="color:${BRAND_BLUE};">${escapeHtml(params.nome.trim())}</strong>!`
    : 'Olá!';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Redefinir senha</title></head>
<body style="margin:0;padding:0;background:#F3F6FA;font-family:Arial,Helvetica,sans-serif;color:#1F2937;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F6FA;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D9E2EC;">
        <tr><td style="background:linear-gradient(135deg,${BRAND_BLUE} 0%,${BRAND_BLUE_DARK} 100%);padding:28px 32px;text-align:center;">
          <img src="${LOGO_URL}" alt="DF Estágios" width="220" style="display:block;margin:0 auto;max-width:220px;width:100%;height:auto;background:#FFFFFF;border-radius:12px;padding:10px 14px;" />
          <p style="margin:16px 0 0 0;color:${BRAND_GOLD};font-size:13px;letter-spacing:1px;text-transform:uppercase;font-weight:700;">Área do estudante</p>
        </td></tr>
        <tr><td style="height:4px;background:${BRAND_GOLD};line-height:4px;font-size:0;">&nbsp;</td></tr>
        <tr><td style="padding:28px 32px 8px 32px;">
          <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;color:${BRAND_BLUE};">Redefinir senha</h1>
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;">${greeting}</p>
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;">Recebemos um pedido para redefinir a senha da sua conta na DF Estágios.</p>
          <p style="margin:0 0 22px 0;font-size:15px;line-height:1.6;">Clique no botão abaixo. O link expira em algumas horas.</p>
          <p style="margin:0 0 22px 0;text-align:center;">
            <a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;background:${BRAND_BLUE};color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:14px 22px;border-radius:8px;">Criar nova senha</a>
          </p>
          <p style="margin:0 0 14px 0;font-size:13px;line-height:1.6;color:#6B7280;">Se o botão não funcionar, copie e cole este link no navegador:<br /><a href="${escapeHtml(params.resetUrl)}" style="color:${BRAND_BLUE};word-break:break-all;">${escapeHtml(params.resetUrl)}</a></p>
          <p style="margin:0;font-size:15px;line-height:1.6;">Se você não pediu isso, ignore este e-mail.</p>
        </td></tr>
        <tr><td style="padding:20px 32px 28px 32px;border-top:1px solid #E5E7EB;background:#F8FAFC;">
          <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#6B7280;">DF Estágios — Agência de Integração</p>
          <p style="margin:0;font-size:12px;line-height:1.5;color:#6B7280;">
            <a href="mailto:${PANEL_ADMIN_EMAIL}" style="color:${BRAND_BLUE};text-decoration:none;">${PANEL_ADMIN_EMAIL}</a>
            &nbsp;·&nbsp;
            <a href="${SITE_URL}" style="color:${BRAND_BLUE};text-decoration:none;">www.estagiosdf.com.br</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

const genericMessage =
  'Se encontrarmos uma conta com este CPF, enviaremos um e-mail com o link para redefinir a senha.';

type StudentMatch = { email: string; nome: string; updatedAt: unknown };

function firestoreString(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const value = (field as { stringValue?: string }).stringValue;
  return typeof value === 'string' ? value : '';
}

function firestoreUpdatedAt(fields: Record<string, unknown> | undefined): unknown {
  const raw = fields?.updatedAt;
  if (!raw || typeof raw !== 'object') return undefined;
  const ts = (raw as { timestampValue?: string }).timestampValue;
  return ts ? new Date(ts) : undefined;
}

/** Admin SDK–equivalent CPF lookup via Firestore REST (no client Firebase SDK). */
async function findStudentsByCpfAdmin(
  sa: ServiceAccount,
  cpfDigits: string
): Promise<StudentMatch[]> {
  const accessToken = await getGoogleAccessToken(
    sa,
    'https://www.googleapis.com/auth/datastore'
  );
  const masked = cpfDigits.replace(
    /^(\d{3})(\d{3})(\d{3})(\d{2})$/,
    '$1.$2.$3-$4'
  );
  const results: StudentMatch[] = [];
  for (const cpfValue of [cpfDigits, masked]) {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'estagiarios' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'cpf' },
                op: 'EQUAL',
                value: { stringValue: cpfValue },
              },
            },
            limit: 10,
          },
        }),
      }
    );
    if (!res.ok) throw new Error('firestore-query');
    const rows = (await res.json()) as Array<{
      document?: { fields?: Record<string, unknown> };
    }>;
    for (const row of rows) {
      const fields = row.document?.fields;
      if (!fields) continue;
      const email = firestoreString(fields.email);
      if (!isValidEmail(email)) continue;
      results.push({
        email,
        nome: firestoreString(fields.nome),
        updatedAt: firestoreUpdatedAt(fields),
      });
    }
  }
  return results;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ApiOk | ApiError>
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cpfDigits = normalizeCpf(String(req.body?.cpf || ''));
  if (cpfDigits.length !== 11) {
    return res.status(400).json({ error: 'Informe um CPF válido.' });
  }

  const ip = clientIp(req);
  if (
    !consumeRateLimit(rateByIp, ip, MAX_REQUESTS_PER_IP) ||
    !consumeRateLimit(rateByCpf, cpfDigits, MAX_REQUESTS_PER_CPF)
  ) {
    return res.status(429).json({
      error: 'Muitas tentativas. Aguarde um pouco e tente de novo.',
    });
  }

  const sa = getServiceAccount();
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail =
    process.env.RESEND_FROM_EMAIL?.trim() || 'contato@estagiosdf.com.br';

  if (!sa || !resendApiKey) {
    return res.status(500).json({ error: 'Configuração do servidor incompleta.' });
  }

  try {
    const matches = await findStudentsByCpfAdmin(sa, cpfDigits);
    const student = [...matches].sort(
      (a, b) => profileUpdatedTime(b.updatedAt) - profileUpdatedTime(a.updatedAt)
    )[0];
    const destination = String(student?.email || '').trim().toLowerCase();
    // Never send reset links to the synthetic Auth domain or the panel inbox.
    if (
      !destination ||
      !isValidEmail(destination) ||
      destination.endsWith(`@${STUDENT_AUTH_DOMAIN}`) ||
      destination === PANEL_ADMIN_EMAIL
    ) {
      return res.status(200).json({ ok: true, message: genericMessage });
    }

    const accessToken = await getGoogleAccessToken(sa);
    const authEmail = studentAuthEmail(cpfDigits);
    await ensureAuthUser(accessToken, authEmail);
    const resetUrl = await generateResetUrl(accessToken, authEmail);

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${FROM_NAME} <${fromEmail}>`,
        to: [destination],
        subject: 'Redefinir senha — DF Estágios',
        html: buildEmailHtml({ nome: student.nome, resetUrl }),
        text: `Olá${student.nome ? `, ${student.nome}` : ''}!\n\nPara redefinir sua senha, abra este link:\n${resetUrl}\n\nSe você não pediu isso, ignore este e-mail.\n\nDF Estágios`,
      }),
    });

    if (!emailRes.ok) {
      return res.status(200).json({ ok: true, message: genericMessage });
    }

    return res.status(200).json({
      ok: true,
      message: genericMessage,
    });
  } catch {
    return res.status(200).json({ ok: true, message: genericMessage });
  }
}
