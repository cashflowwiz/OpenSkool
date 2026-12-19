// Les réglages du studio qui ne sont pas secrets (expéditeur, adresse postale du pied des e-mails, heures d'envoi des
// SMS, programme d'affiliation…), rangés par section dans la table meta. Les clés d'API, elles, sont chiffrées :
// src/lib/reglages.ts.
import 'server-only';
import { one, q } from '../db';

export async function lireSection<T extends object>(section: string, defauts: T): Promise<T> {
  const r = await one<{ valeur: string }>(`select valeur from meta where cle = $1`, [`studio_${section}`]);
  if (!r) return defauts;
  try { return { ...defauts, ...JSON.parse(r.valeur) }; } catch { return defauts; }
}

export async function ecrireSection(section: string, valeur: object): Promise<void> {
  if (!/^[a-z_]{2,40}$/.test(section)) throw new Error('Invalid settings section.');
  await q(`insert into meta (cle, valeur) values ($1, $2) on conflict (cle) do update set valeur = excluded.valeur`,
    [`studio_${section}`, JSON.stringify(valeur)]);
}
