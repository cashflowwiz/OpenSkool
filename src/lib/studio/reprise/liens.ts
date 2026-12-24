// Les adresses d'un compte systeme.io, vers les nôtres : une page, une formation ou une communauté reprise, une image copiée.
// Un lien qui mène ailleurs ne bouge pas.
import 'server-only';
import { q } from '../../db';
import { siteUrl } from '../../config';
import { adresseSure } from '../tunnels/pages';
import { cheminEtape } from '../tunnels/parcours';
import { adresseNue } from './traduire';

export interface Arrivee { chemin: string; etape: string | null; tunnel: string | null; ouverte: boolean }

/** Où mènent maintenant les adresses du compte, tous passages confondus. */
export async function arrivees(): Promise<Map<string, Arrivee>> {
  const lignes = await q<{ url: string; tunnel: string | null; etape: string | null; a: string; b: string | null; ouverte: boolean }>(
    `select i.data->>'url' as url, f.id as tunnel, s.id as etape, f.slug as a, s.slug as b, s.published and f.archived_at is null as ouverte from import_items i join funnel_steps s on s.id = i.local_id join funnels f on f.id = s.funnel_id where i.kind = 'step' and i.data ? 'url'
     union all select i.data->>'url', null, null, case when i.remote_id like 'c%' then '/communaute' else '/p/' || p.slug end, null, p.published from import_items i join products p on p.id = i.local_id where i.kind = 'course' and i.data ? 'url'`);
  return new Map(lignes.flatMap((l) => { const a = adresseNue(l.url); return a ? [[a, { chemin: l.b ? cheminEtape(l.a, l.b) : l.a, etape: l.etape, tunnel: l.tunnel, ouverte: l.ouverte }] as const] : []; }));
}
export const arriveeDe = (u: string, vers: Map<string, Arrivee>): Arrivee | null => { const a = adresseNue(u); return (a ? vers.get(a) : null) ?? null; };
/** La nouvelle adresse d'un lien, ou la sienne s'il mène ailleurs. */
export function suivre(u: string, vers: Map<string, Arrivee>): string {
  const a = arriveeDe(u, vers);
  return a ? adresseSure(`${siteUrl()}${a.chemin}`) ?? u : u;
}

/** La page qui a remplacé celle de cette adresse, sur le domaine que la personne a gardé ; null : aucune. Le chemin décide :
 *  le compte pouvait répondre sur plusieurs domaines, et le site n'en a qu'un. */
export async function remplacante(chemin: string): Promise<string | null> {
  const a = adresseNue(`${siteUrl()}${chemin}`);
  if (!a?.includes('/')) return null;
  const vers = await arrivees(), fin = a.slice(a.indexOf('/'));
  return (vers.get(a) ?? [...vers].find(([u]) => u.includes('/') && u.slice(u.indexOf('/')) === fin)?.[1])?.chemin ?? null;
}

/** La page qui s'ouvrait à la racine de ce domaine-là, une fois publiée ici ; null : aucune. */
export async function accueilRepris(): Promise<string | null> {
  const v = arriveeDe(siteUrl(), await arrivees());
  return v?.ouverte ? v.chemin : null;
}

/** Les images du compte : leur adresse ici, ou null quand elles n'existent plus. Une image restée là-bas n'y est pas. */
export async function imagesIci(): Promise<Map<string, string | null>> {
  const l = await q<{ remote_id: string; url: string | null }>(`select remote_id, data->>'url' as url from import_items where kind = 'image' and (data ? 'url' or data ? 'absente')`);
  return new Map(l.map((i) => [i.remote_id, i.url]));
}

/** Un texte, avec ses liens et ses images à leur nouvelle adresse. */
export function reecrire(md: string, lien: (u: string) => string, images: Map<string, string | null>): string {
  return md.replace(/!\[[^\]]*\]\((https:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g, (tout, u: string) => (images.get(u) === null ? '' : tout))
    .replace(/(?<!!)\[\s*\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '')
    .replace(/\]\((https:\/\/[^\s)]+)/g, (_, u: string) => `](${images.get(u) ?? lien(u)}`)
    .replace(/\n{3,}/g, '\n\n').trim();
}
