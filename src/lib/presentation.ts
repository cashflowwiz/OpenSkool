// Ce que la page de vente montre du site à un visiteur sans compte : les chiffres de la communauté et le créateur.
// Rien ici ne sort tant que la page n'est pas en ligne et que le formateur ne l'a pas coché (admin, Page de vente).
import 'server-only';
import { one } from './db';
import { adminEmails } from './config';
import { vente } from './marque';

export interface Createur { id: string; nom: string; email: string; photo_maj: Date | null }

// Le créateur affiché : le premier administrateur qui a un nom.
export async function createur(): Promise<Createur | null> {
  return one<Createur>(
    `select id, coalesce(nullif(trim(name), ''), nullif(trim(prenom), '')) as nom, email, photo_maj from users
     where (is_admin or lower(email) = any($1::text[])) and coalesce(nullif(trim(name), ''), nullif(trim(prenom), '')) is not null
     order by is_admin desc, created_at limit 1`, [[...adminEmails()]]);
}

// Une image envoyée depuis l'admin n'est publique que si la page de vente, en ligne, la montre, ou si c'est celle d'une
// offre : un bon de commande la montre à des acheteurs sans compte.
export async function imagePublique(id: string): Promise<boolean> {
  const url = `/api/image/${id}`, v = await vente();
  return (v.active && v.images.includes(url)) || Boolean(await one(`select 1 from offers where image_url = $1 and archived_at is null limit 1`, [url]));
}
