// Ce qu'une ligne achetée donne : des cours, tout l'espace membre, des tags, des séquences. L'accès d'une ligne suit
// son état réel (payée, remboursée, en litige, abonnement arrêté) : majAcces() le recalcule et n'agit que s'il change.
//
// Chaque ligne écrit sa propre commande dans l'espace membre (orders « ve_<ligne> », fournisseur « studio »), sans
// montant ni paiement : elle ouvre l'accès sans entrer une deuxième fois dans les chiffres de l'espace. Fermer une
// ligne ne ferme donc jamais l'accès donné par une autre.
import 'server-only';
import { q, one } from '../../db';
import { appliquerCommande, accueillir, type LigneNormalisee } from '../../paiements/commandes';
import { REF_TOUT, ligneOuvre } from '../../paiements/acces';
import { ajouterTag, retirerTag } from '../contacts';
import { emettre } from '../evenements';
import { inscrireSequence, sortirSequence } from '../messages/sequences';

export interface Dons { courses?: string[]; whole_space?: boolean; tags?: string[]; sequences?: string[]; files?: { name: string; url: string }[] }

interface LigneAcces {
  id: string; sale_id: string; title: string; status: string; access_active: boolean; grants: Dons; tags_added: string[]; paid_at: Date | null;
  contact_id: string; email: string | null; first_name: string | null; last_name: string | null; user_id: string | null; voulu: boolean;
}

// L'accès voulu : la ligne est payée, aucun litige n'est ouvert ou perdu sur ses débits, et son abonnement court encore
// (en retard de paiement compris : les nouveaux essais sont en cours) ou s'est terminé en ayant tout payé.
const VOULU = `(i.status = 'paid'
  and not exists (select 1 from charge_items ci join charges c on c.id = ci.charge_id where ci.sale_item_id = i.id and c.dispute_status in ('open','lost'))
  and not exists (select 1 from subscriptions a where a.sale_item_id = i.id and a.status = 'canceled'))`;

// Un contact effacé n'a plus d'adresse ; son compte de membre, s'il en avait un, reste celui de cette commande.
const lire = (id: string) => one<LigneAcces>(
  `select i.id, i.sale_id, i.title, i.status, i.access_active, i.grants, i.tags_added, i.paid_at, s.contact_id,
     case when k.deleted_at is null then k.email else (select u.email from orders o join users u on u.id = o.user_id where o.uuid = 've_' || i.id) end as email, k.first_name, k.last_name, k.user_id,
     ${VOULU} as voulu
   from sale_items i join sales s on s.id = i.sale_id join contacts k on k.id = s.contact_id where i.id = $1`, [id]);

/** Met l'accès d'une ligne d'accord avec son état. `rejouer` : réapplique même sans changement (reprise après un échec). */
export async function majAcces(ligneId: string, rejouer = false): Promise<void> {
  const l = await lire(ligneId);
  if (!l) return;
  const change = await q(`update sale_items set access_active = $2, revoked_at = case when $2 then null else now() end where id = $1 and access_active <> $2 returning id`, [l.id, l.voulu]);
  if (change.length === 0 && !rejouer) return;
  try {
    if (l.voulu) await ouvrir(l); else await fermer(l);
  } catch (e) {
    // L'état d'avant revient : la tâche de reprise verra qu'il reste à faire.
    if (change.length) await q(`update sale_items set access_active = not $2 where id = $1 and access_active = $2`, [l.id, l.voulu]);
    throw e;
  }
}

async function commandeEspace(l: LigneAcces, ouverte: boolean) {
  const items: LigneNormalisee[] = [
    ...(l.grants.whole_space ? [REF_TOUT] : []), ...(l.grants.courses ?? []).map((c) => `formation:${c}`),
  ].map((ref, i) => ({ id: i + 1, product_uuid: ref, offer_uuid: null, title: l.title, is_fulfillable: ouverte }));
  if (items.length === 0) return null;
  const maintenant = new Date().toISOString();
  return appliquerCommande({
    uuid: `ve_${l.id}`, provider: 'studio', email: l.email, prenom: l.first_name, nom: l.last_name, mode: 'one_off',
    amount_excl_tax: null, currency: null, first_paid_at: new Date(l.paid_at ?? maintenant).toISOString(),
    access_revoked_at: ouverte ? null : maintenant, items, payments: [], created_at: maintenant, updated_at: maintenant,
  }, true);
}

async function ouvrir(l: LigneAcces): Promise<void> {
  const a = await commandeEspace(l, true);
  if (a) {
    if (a.userId) await q(`update contacts set user_id = $2 where id = $1 and user_id is null and deleted_at is null`, [l.contact_id, a.userId]);
    // La notification dans l'espace seulement : le lien d'entrée part avec le reçu.
    await accueillir(a, false);
    for (const p of a.nouveauxProduits) {
      await emettre(l.contact_id, 'course.access_granted', { course_id: p.id.startsWith('global:') ? null : p.id, title: p.title });
    }
  }
  const poses = new Set(l.tags_added);
  for (const tag of l.grants.tags ?? []) if (await ajouterTag(l.contact_id, { id: tag })) poses.add(tag);
  await q(`update sale_items set tags_added = $2::text::jsonb where id = $1`, [l.id, JSON.stringify([...poses])]);
  for (const s of l.grants.sequences ?? []) await inscrireSequence(l.contact_id, s);
}

async function fermer(l: LigneAcces): Promise<void> {
  // Un don qu'une autre ligne active du même contact porte encore reste en place.
  const autres = await q<{ grants: Dons }>(
    `select i.grants from sale_items i join sales s on s.id = i.sale_id where s.contact_id = $1 and i.id <> $2 and i.access_active and i.status = 'paid'`, [l.contact_id, l.id]);
  const garde = (cle: 'tags' | 'sequences', id: string) => autres.some((x) => (x.grants[cle] ?? []).includes(id));

  const cours = l.grants.whole_space
    ? await q<{ id: string | null; title: string }>(`select null::uuid as id, 'The full members area' as title`)
    : await q<{ id: string; title: string }>(`select id, title from products where id::text in (select jsonb_array_elements_text($1::text::jsonb))`, [JSON.stringify(l.grants.courses ?? [])]);
  const avait = new Set<string | null>();
  for (const c of cours) if (await aAcces(l.user_id, c.id)) avait.add(c.id);
  await commandeEspace(l, false);
  for (const c of cours) {
    if (avait.has(c.id) && !(await aAcces(l.user_id, c.id))) await emettre(l.contact_id, 'course.access_revoked', { course_id: c.id, title: c.title });
  }
  for (const tag of l.tags_added) if (!garde('tags', tag)) await retirerTag(l.contact_id, tag);
  for (const s of l.grants.sequences ?? []) if (!garde('sequences', s)) await sortirSequence(l.contact_id, s);
}

// Le contact a-t-il accès à ce cours (ou à tout l'espace, sans cours), par n'importe quel achat ?
async function aAcces(userId: string | null, coursId: string | null): Promise<boolean> {
  if (!userId) return false;
  const r = coursId
    ? await one(`select 1 from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable join products p on p.id = $2
                 where o.user_id = $1 and o.deleted_at is null and ${ligneOuvre('i', 'p')} limit 1`, [userId, coursId])
    : await one(`select 1 from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
                 where o.user_id = $1 and o.deleted_at is null and (i.product_uuid = $2 or i.product_uuid in (select product_uuid from acces_global)) limit 1`, [userId, REF_TOUT]);
  return Boolean(r);
}
