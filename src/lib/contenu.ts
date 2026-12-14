// Le contenu vu par un membre : ce qu'il possède, ce qu'il peut découvrir, sa progression.
// Une leçon verrouillée ne transmet au navigateur que son titre : ni vidéo, ni texte. Le flou
// affiché est un décor, pas le vrai contenu masqué.
import 'server-only';
import { q, one } from './db';
import type { Utilisateur } from './auth';
import { ligneOuvre } from './paiements/acces';

export interface Produit {
  id: string; slug: string; title: string; description: string; cover_url: string | null;
  buy_url: string | null; published: boolean; acces: boolean; total: number; faites: number;
}

export async function produitsAccessibles(u: Utilisateur): Promise<Set<string>> {
  if (u.admin) return new Set((await q<{ id: string }>(`select id from products`)).map((r) => r.id));
  // En vue client, l'administrateur voit ce que voit un abonné à tout l'espace : toutes les formations publiées ouvertes.
  if (u.vueClient) return new Set((await q<{ id: string }>(`select id from products where published`)).map((r) => r.id));
  const rows = await q<{ id: string }>(
    `select distinct p.id from products p
     join order_items i on ${ligneOuvre('i', 'p')} and i.is_fulfillable
     join orders o on o.uuid = i.order_uuid and o.user_id = $1 and o.deleted_at is null`,
    [u.id],
  );
  return new Set(rows.map((r) => r.id));
}

export async function catalogue(u: Utilisateur): Promise<Produit[]> {
  const acces = await produitsAccessibles(u);
  const rows = await q<Omit<Produit, 'acces'>>(
    `select p.id, p.slug, p.title, p.description, p.cover_url, coalesce(p.buy_url, (select g.buy_url from acces_global g where g.buy_url is not null order by g.product_uuid limit 1)) as buy_url, p.published,
       (select count(*)::int from lessons l where l.product_id = p.id and l.published) as total,
       (select count(*)::int from lessons l join progress g on g.lesson_id = l.id and g.user_id = $1
          where l.product_id = p.id and l.published) as faites
     from products p where p.published or $2
     order by p.position, p.created_at`,
    [u.id, u.admin],
  );
  return rows.map((r) => ({ ...r, total: Number(r.total), faites: Number(r.faites), acces: acces.has(r.id) }));
}

export interface LeconCourte {
  id: string; slug: string; title: string; published: boolean; is_free_preview: boolean; faite: boolean; section_id: string;
}
export interface Section { id: string; title: string; lecons: LeconCourte[] }

export async function programme(productId: string, u: Utilisateur): Promise<Section[]> {
  const sections = await q<{ id: string; title: string }>(
    `select id, title from sections where product_id = $1 order by position, title`, [productId]);
  const lecons = await q<LeconCourte>(
    `select l.id, l.slug, l.title, l.published, l.is_free_preview, l.section_id, (g.user_id is not null) as faite
     from lessons l join sections s on s.id = l.section_id
     left join progress g on g.lesson_id = l.id and g.user_id = $2
     where l.product_id = $1
     order by s.position, s.title, l.position, l.created_at`,
    [productId, u.id],
  );
  // Toutes les sections et leçons, publiées ou non : une leçon non publiée s'affiche « À venir », sans lien pour un
  // membre. Pour naviguer et compter, garder seulement les ouvrables (ouvrable()).
  return sections.map((s) => ({ ...s, lecons: lecons.filter((l) => l.section_id === s.id) }));
}

// Une leçon où l'on peut aller : publiée, ou n'importe laquelle pour l'administrateur.
export function ouvrable(l: LeconCourte, u: Utilisateur): boolean {
  return l.published || u.admin;
}

export async function produitParSlug(slug: string, u: Utilisateur) {
  const p = await one<Omit<Produit, 'acces' | 'total' | 'faites'> & { payment_ref: string | null }>(
    `select p.id, p.slug, p.title, p.description, p.cover_url, coalesce(p.buy_url, (select g.buy_url from acces_global g where g.buy_url is not null order by g.product_uuid limit 1)) as buy_url, p.published, p.payment_ref from products p
     where p.slug = $1 and (p.published or $2)`, [slug, u.admin]);
  if (!p) return null;
  const acces = (await produitsAccessibles(u)).has(p.id);
  return { ...p, acces };
}

export interface LeconComplete {
  id: string; slug: string; title: string; video_url: string | null; body_md: string;
  published: boolean; is_free_preview: boolean; updated_at: Date;
}

// La leçon complète, seulement si le membre y a droit.
export async function leconPourMembre(productId: string, slug: string, aAcces: boolean): Promise<{ lecon: LeconComplete | null; verrouillee: boolean; titre: string; id: string } | null> {
  const l = await one<LeconComplete>(
    `select id, slug, title, video_url, body_md, published, is_free_preview, updated_at from lessons where product_id = $1 and slug = $2`,
    [productId, slug]);
  if (!l) return null;
  const ouverte = aAcces || l.is_free_preview;
  return { lecon: ouverte ? l : null, verrouillee: !ouverte, titre: l.title, id: l.id };
}

export async function reprendre(u: Utilisateur): Promise<{ produit: string; slugProduit: string; lecon: string; slugLecon: string } | null> {
  return one(
    `select p.title as produit, p.slug as "slugProduit", l.title as lecon, l.slug as "slugLecon"
     from lesson_views v join lessons l on l.id = v.lesson_id join products p on p.id = v.product_id
     where v.user_id = $1 and l.published and p.published
     order by v.last_viewed_at desc limit 1`,
    [u.id]);
}

export async function ctasActifs(): Promise<{ id: string; title: string; body: string; button_label: string; url: string; image_url: string | null }[]> {
  return q(`select id, title, body, button_label, url, image_url from ctas where active order by position, title`);
}
