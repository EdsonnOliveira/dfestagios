import type { NextApiRequest, NextApiResponse } from 'next';
import { toStudentCompany } from '../../../lib/studentPortal';
import { isStudentAccountEmail } from '../../../lib/studentAuth';
import {
  getFirestoreDocument,
  lookupIdTokenUser,
  queryFirestoreDocuments,
} from '../../../server/firebaseAdmin';
import type { Cliente } from '../../../types/firebase';

type Ok = {
  ok: true;
  companies: ReturnType<typeof toStudentCompany>[];
};

type Err = { error: string };

function readBearer(req: NextApiRequest): string {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Ok | Err>
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const idToken = readBearer(req);
  if (!idToken) {
    res.status(401).json({ error: 'Não autenticado.' });
    return;
  }

  let user: { email: string; localId: string } | null;
  try {
    user = await lookupIdTokenUser(idToken);
  } catch {
    res.status(503).json({ error: 'Serviço de autenticação indisponível.' });
    return;
  }
  if (!user || !isStudentAccountEmail(user.email)) {
    res.status(403).json({ error: 'Acesso restrito a estudantes.' });
    return;
  }

  try {
    const own = await getFirestoreDocument('estagiarios', user.localId);
    const byAuth = await queryFirestoreDocuments(
      'estagiarios',
      'authUid',
      'EQUAL',
      user.localId,
      5
    );
    const profileIds = new Set<string>();
    if (own?.id) profileIds.add(String(own.id));
    for (const item of byAuth) {
      if (item.id) profileIds.add(String(item.id));
    }
    if (profileIds.size === 0) {
      res.status(200).json({ ok: true, companies: [] });
      return;
    }

    const clientIds = new Set<string>();
    for (const estagiarioId of profileIds) {
      const links = await queryFirestoreDocuments(
        'vinculacoes',
        'estagiarioId',
        'EQUAL',
        estagiarioId,
        50
      );
      for (const link of links) {
        if (typeof link.clienteId === 'string' && link.clienteId.trim()) {
          clientIds.add(link.clienteId.trim());
        }
      }
      const events = await queryFirestoreDocuments(
        'relatorioAdministrativoEventos',
        'estagiarioId',
        'EQUAL',
        estagiarioId,
        50
      );
      for (const event of events) {
        if (typeof event.clienteId === 'string' && event.clienteId.trim()) {
          clientIds.add(event.clienteId.trim());
        }
      }
    }

    const companies = [];
    for (const clienteId of clientIds) {
      const raw = await getFirestoreDocument('clientes', clienteId);
      if (!raw) continue;
      companies.push(toStudentCompany(raw as unknown as Cliente));
    }

    res.status(200).json({ ok: true, companies });
  } catch (error) {
    console.error('student companies failed:', error);
    res.status(503).json({ error: 'Não foi possível carregar as empresas.' });
  }
}
