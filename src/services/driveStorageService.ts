import { isPanelAdminEmail } from '../constants/admin';
import { auth } from '../lib/firebase';
import { assertPanelUser } from '../lib/panelAuth';

export const DRIVE_BUCKET = 'painel-drive';

const NAME_MARKER = '###';
const ALLOWED_DRIVE_PREFIXES = ['contrato/', 'termo/', 'outro/'] as const;

export type DriveCategory = 'contrato' | 'termo' | 'outro';

function assertAllowedDrivePath(fullPath: string): void {
  const path = fullPath.trim();
  if (
    !path ||
    path.includes('..') ||
    path.includes('\\') ||
    !ALLOWED_DRIVE_PREFIXES.some((prefix) => path.startsWith(prefix))
  ) {
    throw new Error('Caminho de arquivo não autorizado.');
  }
}

export interface DriveFileRow {
  storageName: string;
  fullPath: string;
  category: DriveCategory;
  displayName: string;
  createdAt: string | null;
  size: number | null;
  mimeType: string | null;
}

export function displayNameFromStorageName(storageName: string): string {
  const i = storageName.indexOf(NAME_MARKER);
  if (i === -1) return storageName;
  return storageName.slice(i + NAME_MARKER.length);
}

async function authHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login para continuar.');
  const idToken = await user.getIdToken();
  return { Authorization: `Bearer ${idToken}` };
}

async function fileToBase64(file: File): Promise<string> {
  const buffer = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < buffer.length; i += 1) {
    binary += String.fromCharCode(buffer[i]!);
  }
  return btoa(binary);
}

export type DriveUploadResult = { path: string; proof?: string };

export const driveStorageService = {
  async upload(
    category: DriveCategory,
    file: File,
    options?: { formLinkToken?: string }
  ): Promise<DriveUploadResult> {
    const contentBase64 = await fileToBase64(file);

    if (isPanelAdminEmail(auth.currentUser?.email)) {
      await assertPanelUser();
      const headers = {
        'Content-Type': 'application/json',
        ...(await authHeader()),
      };
      const res = await fetch('/api/drive/upload', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          category,
          fileName: file.name,
          contentType: file.type || 'application/octet-stream',
          contentBase64,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        path?: string;
        error?: string;
      };
      if (!res.ok || !body.ok || !body.path) {
        throw new Error(body.error || 'Falha ao enviar o arquivo.');
      }
      return { path: body.path };
    }

    // Public contract/aceite: signed form-link token → service-role upload.
    const formToken = options?.formLinkToken?.trim();
    if (!formToken) {
      throw new Error('Link de formulário necessário para enviar arquivos.');
    }
    if (category !== 'contrato' && category !== 'termo') {
      throw new Error('Upload não autorizado.');
    }
    const res = await fetch('/api/drive/form-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: formToken,
        category,
        fileName: file.name,
        contentType: file.type || 'application/pdf',
        contentBase64,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      path?: string;
      proof?: string;
      error?: string;
    };
    if (!res.ok || !body.ok || !body.path || !body.proof) {
      throw new Error(body.error || 'Falha ao enviar o arquivo.');
    }
    return { path: body.path, proof: body.proof };
  },

  async listAll(): Promise<DriveFileRow[]> {
    await assertPanelUser();
    const headers = await authHeader();
    const res = await fetch('/api/drive/list', { headers });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      files?: DriveFileRow[];
      error?: string;
    };
    if (!res.ok || !body.ok || !Array.isArray(body.files)) {
      throw new Error(body.error || 'Não foi possível listar arquivos.');
    }
    return body.files;
  },

  async getSignedDownloadUrl(
    fullPath: string,
    options?: { formLinkToken?: string }
  ): Promise<string> {
    assertAllowedDrivePath(fullPath);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (auth.currentUser) {
      Object.assign(headers, await authHeader());
    }
    const res = await fetch('/api/drive/signed-url', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        path: fullPath,
        ...(options?.formLinkToken
          ? { token: options.formLinkToken }
          : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      url?: string;
      error?: string;
    };
    if (!res.ok || !body.ok || !body.url) {
      throw new Error(body.error || 'Não foi possível gerar o link de download.');
    }
    return body.url;
  },

  async getFileBlob(
    fullPath: string,
    options?: { formLinkToken?: string }
  ): Promise<Blob> {
    const url = await this.getSignedDownloadUrl(fullPath, options);
    const res = await fetch(url);
    if (!res.ok) throw new Error('Arquivo indisponível.');
    return res.blob();
  },

  async remove(fullPath: string): Promise<void> {
    assertAllowedDrivePath(fullPath);
    if (!auth.currentUser) {
      // Public forms cannot delete; leave orphan and overwrite via new UUID path.
      return;
    }
    await assertPanelUser();
    const headers = {
      'Content-Type': 'application/json',
      ...(await authHeader()),
    };
    const res = await fetch('/api/drive/remove', {
      method: 'POST',
      headers,
      body: JSON.stringify({ path: fullPath }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !body.ok) {
      throw new Error(body.error || 'Não foi possível remover o arquivo.');
    }
  },
};
