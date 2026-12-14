import { createSign } from 'crypto';

export const FIREBASE_PROJECT_ID = 'estagiosdf-84d0a';

export type ServiceAccount = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

function base64Url(input: Buffer | string): string {
  const buffer = typeof input === 'string' ? Buffer.from(input) : input;
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function getServiceAccount(): ServiceAccount | null {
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

export async function getGoogleAccessToken(
  sa: ServiceAccount,
  scope: string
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
  if (!tokenRes.ok) throw new Error('google_token');
  const tokenBody = (await tokenRes.json()) as { access_token?: string };
  if (!tokenBody.access_token) throw new Error('google_token');
  return tokenBody.access_token;
}

export type FirestoreValue = {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  stringValue?: string;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
};

function decodeFirestoreValue(value: FirestoreValue | undefined): unknown {
  if (!value) return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) {
    const parsed = new Date(value.timestampValue || '');
    return Number.isNaN(parsed.getTime()) ? value.timestampValue : parsed;
  }
  if ('arrayValue' in value) {
    return (value.arrayValue?.values || []).map((item) =>
      decodeFirestoreValue(item)
    );
  }
  if ('mapValue' in value) {
    return decodeFirestoreFields(value.mapValue?.fields || {});
  }
  return undefined;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = decodeFirestoreValue(value);
  }
  return out;
}

export async function getFirestoreDocument(
  collection: string,
  documentId: string
): Promise<Record<string, unknown> | null> {
  const sa = getServiceAccount();
  if (!sa) throw new Error('missing_service_account');
  const accessToken = await getGoogleAccessToken(
    sa,
    'https://www.googleapis.com/auth/datastore'
  );
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(documentId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('firestore_get');
  const body = (await res.json()) as {
    fields?: Record<string, FirestoreValue>;
  };
  if (!body.fields) return null;
  return { id: documentId, ...decodeFirestoreFields(body.fields) };
}

export async function patchFirestoreDocument(
  collection: string,
  documentId: string,
  fields: Record<string, FirestoreValue>
): Promise<void> {
  const sa = getServiceAccount();
  if (!sa) throw new Error('missing_service_account');
  const accessToken = await getGoogleAccessToken(
    sa,
    'https://www.googleapis.com/auth/datastore'
  );
  const fieldPaths = Object.keys(fields);
  const url = new URL(
    `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(documentId)}`
  );
  for (const path of fieldPaths) {
    url.searchParams.append('updateMask.fieldPaths', path);
  }
  const res = await fetch(url.toString(), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error('firestore_patch');
}

export function firestoreString(value: string): FirestoreValue {
  return { stringValue: value };
}

export function firestoreBoolean(value: boolean): FirestoreValue {
  return { booleanValue: value };
}

export function firestoreTimestamp(value: Date = new Date()): FirestoreValue {
  return { timestampValue: value.toISOString() };
}

export function encodeFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return { integerValue: String(value) };
    return { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === undefined) continue;
      fields[key] = encodeFirestoreValue(entry);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function encodeFirestoreFields(
  data: Record<string, unknown>
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    fields[key] = encodeFirestoreValue(value);
  }
  return fields;
}

async function getDatastoreToken(): Promise<string> {
  const sa = getServiceAccount();
  if (!sa) throw new Error('missing_service_account');
  return getGoogleAccessToken(sa, 'https://www.googleapis.com/auth/datastore');
}

export async function createFirestoreDocument(
  collection: string,
  data: Record<string, unknown>,
  documentId?: string
): Promise<string> {
  const accessToken = await getDatastoreToken();
  const fields = encodeFirestoreFields(data);
  if (documentId) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(collection)}?documentId=${encodeURIComponent(documentId)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) throw new Error('firestore_create');
    return documentId;
  }
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(collection)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error('firestore_create');
  const body = (await res.json()) as { name?: string };
  const id = body.name?.split('/').pop();
  if (!id) throw new Error('firestore_create');
  return id;
}

export async function patchFirestoreData(
  collection: string,
  documentId: string,
  data: Record<string, unknown>
): Promise<void> {
  await patchFirestoreDocument(collection, documentId, encodeFirestoreFields(data));
}

export async function queryFirestoreDocuments(
  collection: string,
  fieldPath: string,
  op: 'EQUAL',
  value: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const accessToken = await getDatastoreToken();
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op,
            value: { stringValue: value },
          },
        },
        limit,
      },
    }),
  });
  if (!res.ok) throw new Error('firestore_query');
  const rows = (await res.json()) as Array<{
    document?: {
      name?: string;
      fields?: Record<string, FirestoreValue>;
    };
  }>;
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const doc = row.document;
    if (!doc?.name || !doc.fields) continue;
    const id = doc.name.split('/').pop() || '';
    out.push({ id, ...decodeFirestoreFields(doc.fields) });
  }
  return out;
}

export async function lookupIdTokenEmail(
  idToken: string
): Promise<string | null> {
  const sa = getServiceAccount();
  if (!sa) throw new Error('missing_service_account');
  const accessToken = await getGoogleAccessToken(
    sa,
    'https://www.googleapis.com/auth/identitytoolkit'
  );
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/accounts:lookup`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!res.ok) return null;
  const body = (await res.json()) as {
    users?: Array<{ email?: string }>;
  };
  const email = body.users?.[0]?.email?.trim();
  return email || null;
}

export async function lookupIdTokenUser(
  idToken: string
): Promise<{ email: string; localId: string } | null> {
  const sa = getServiceAccount();
  if (!sa) throw new Error('missing_service_account');
  const accessToken = await getGoogleAccessToken(
    sa,
    'https://www.googleapis.com/auth/identitytoolkit'
  );
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/accounts:lookup`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!res.ok) return null;
  const body = (await res.json()) as {
    users?: Array<{ email?: string; localId?: string }>;
  };
  const user = body.users?.[0];
  const email = user?.email?.trim();
  const localId = user?.localId?.trim();
  if (!email || !localId) return null;
  return { email, localId };
}
