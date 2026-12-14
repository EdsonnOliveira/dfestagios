import type { NextApiRequest, NextApiResponse } from 'next';
import { toStudentInterviewView } from '../../../lib/studentPortal';
import { isStudentAccountEmail } from '../../../lib/studentAuth';
import {
  getFirestoreDocument,
  lookupIdTokenUser,
  queryFirestoreDocuments,
} from '../../../server/firebaseAdmin';
import type { Entrevista } from '../../../types/firebase';

type Ok = {
  ok: true;
  interviews: ReturnType<typeof toStudentInterviewView>[];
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
      res.status(200).json({ ok: true, interviews: [] });
      return;
    }

    const interviewIds = new Set<string>();
    for (const estagiarioId of profileIds) {
      const candidates = await queryFirestoreDocuments(
        'entrevistaCandidatos',
        'estagiarioId',
        'EQUAL',
        estagiarioId,
        50
      );
      for (const candidate of candidates) {
        if (
          typeof candidate.entrevistaId === 'string' &&
          candidate.entrevistaId.trim()
        ) {
          interviewIds.add(candidate.entrevistaId.trim());
        }
      }
    }

    const interviews = [];
    for (const entrevistaId of interviewIds) {
      const raw = await getFirestoreDocument('entrevistas', entrevistaId);
      if (!raw) continue;
      interviews.push(toStudentInterviewView(raw as unknown as Entrevista));
    }

    res.status(200).json({ ok: true, interviews });
  } catch (error) {
    console.error('student interviews failed:', error);
    res.status(503).json({ error: 'Não foi possível carregar as entrevistas.' });
  }
}
