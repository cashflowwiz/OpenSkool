// Le suivi des affiliés : le lien /a/<code> pose un cookie, qui dit plus tard quel affilié a amené l'inscrit ou l'acheteur.
import 'server-only';
import { cookies } from 'next/headers';
import { one } from '../../db';
import { lireProgramme } from './programme';

export const COOKIE_AFFILIE = 'aff';

/** L'affilié du dernier lien suivi par ce visiteur, s'il est toujours actif et le programme ouvert ; sinon null. */
export async function affilieCourant(): Promise<string | null> {
  const code = (await cookies()).get(COOKIE_AFFILIE)?.value;
  if (!code || !/^[a-z0-9-]{3,40}$/.test(code)) return null;
  if (!(await lireProgramme()).actif) return null;
  const a = await one<{ id: string }>(`select id from affiliates where code = $1 and status = 'active'`, [code]);
  return a?.id ?? null;
}
