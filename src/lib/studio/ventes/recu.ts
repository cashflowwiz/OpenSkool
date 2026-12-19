// Les e-mails de vente : un seul reçu par vente, qui liste tout (offre, bumps, offres acceptées ensuite) avec le lien
// d'accès, et les e-mails d'un abonnement dont le paiement a échoué.
//
// Le reçu part à la fin du parcours (page de remerciement), ou 15 minutes après le dernier achat si l'acheteur s'arrête
// en route. S'il accepte encore une offre après l'envoi, un reçu à jour, complet, lui confirme ce nouveau débit.
import 'server-only';
import { q, one } from '../../db';
import { siteUrl, fuseau } from '../../config';
import { creerJetonConnexion, VALIDITE_BIENVENUE_MS } from '../../comptes';
import { empreinte, jeton } from '../../securite';
import { marque } from '../../marque';
import { montant } from '../argent';
import { planifier } from '../taches';
import { envoyerEmailAuContact } from '../messages/envoi';
import type { Dons } from './acces';
import { phraseSuite, jourDe, type Suite } from './calcul';

// Une tâche par nombre de lignes : un achat fait pendant qu'un reçu part garde la sienne, et la nouvelle remplace celles
// qui attendent encore.
export async function planifierRecu(saleId: string, quand: Date): Promise<void> {
  const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from sale_items where sale_id = $1 and status in ('paid','refunded')`, [saleId]);
  await q(`delete from jobs where done_at is null and locked_until is null and kind = 'ventes.recu' and cle like $1 and cle <> $2`, [`ventes.recu:${saleId}:%`, `ventes.recu:${saleId}:${n}`]);
  await planifier('ventes.recu', { sale_id: saleId }, quand, `ventes.recu:${saleId}:${n}`);
}

/** L'acheteur est arrivé au bout des offres : le reçu peut partir. */
export async function terminerParcours(saleId: string): Promise<void> {
  const r = await one<{ id: string }>(`update sales set completed_at = coalesce(completed_at, now()) where id = $1 and status <> 'pending' and status <> 'failed' returning id`, [saleId]);
  if (r) await planifierRecu(saleId, new Date());
}

// Un lien personnel vers la page de l'abonnement (changer de carte, résilier), sans connexion. Seule l'empreinte est gardée.
export async function lienAbonnement(subscriptionId: string): Promise<string> {
  const t = jeton();
  await q(`insert into subscription_links (token_hash, subscription_id, expires_at) values ($1, $2, now() + interval '400 days')`, [empreinte(t), subscriptionId]);
  return `${siteUrl()}/paiement/abonnement?t=${t}`;
}
export async function abonnementDuLien(t: unknown): Promise<string | null> {
  if (typeof t !== 'string' || !/^[A-Za-z0-9_-]{40,60}$/.test(t)) return null;
  return (await one<{ subscription_id: string }>(`select subscription_id from subscription_links where token_hash = $1 and expires_at > now()`, [empreinte(t)]))?.subscription_id ?? null;
}

// Un titre d'offre est écrit par le vendeur : ses signes de mise en forme restent des caractères.
const md = (s: string): string => s.replace(/([\\`*_[\]<>#|{}])/g, '\\$1');

export async function envoyerRecu(saleId: string): Promise<void> {
  const v = await one<{ id: string; number: string; contact_id: string; currency: string; paid_at: Date; receipt_items: number; receipt_sent_at: Date | null; user_id: string | null; code: string | null; test: boolean; shipping: unknown }>(
    `select s.id, s.number, s.contact_id, s.currency, s.paid_at, s.receipt_items, s.receipt_sent_at, k.user_id, c.code, s.test, s.shipping
     from sales s join contacts k on k.id = s.contact_id left join coupons c on c.id = s.coupon_id
     where s.id = $1 and s.paid_at is not null and k.deleted_at is null`, [saleId]);
  if (!v) return;
  const lignes = await q<{ id: string; title: string; amount_cents: number; discount_cents: number; plan: Suite | null; grants: Dons; status: string; abonnement: string | null }>(
    `select i.id, i.title, i.amount_cents, i.discount_cents, i.plan, i.grants, i.status,
       (select a.id from subscriptions a where a.sale_item_id = i.id and a.status <> 'completed') as abonnement
     from sale_items i where i.sale_id = $1 and i.status in ('paid','refunded') order by i.position, i.created_at`, [saleId]);
  // Tout est déjà dans le reçu envoyé.
  if (lignes.length === 0 || lignes.length <= v.receipt_items) return;

  const tz = fuseau();
  const brut = lignes.reduce((s, l) => s + l.amount_cents, 0), remise = lignes.reduce((s, l) => s + l.discount_cents, 0);
  const texte: string[] = ['Hi {{first_name|there}},', v.receipt_sent_at ? 'Your order has been updated. Here is everything in it.' : 'Thanks for your order. Here is everything in it.'];
  texte.push(`**Order #${v.number}**, ${jourDe(new Date(v.paid_at).toISOString(), tz)}`);
  texte.push(lignes.map((l) => `- ${md(l.title)}: ${montant(l.amount_cents, v.currency)}`).join('\n'));
  if (remise > 0) texte.push(`Discount${v.code ? ` (${md(v.code)})` : ''}: -${montant(remise, v.currency)}`);
  texte.push(`**Total paid: ${montant(brut - remise, v.currency)}**`);
  const suites = lignes.filter((l) => l.plan && l.plan.amount_cents > 0 && l.abonnement);
  if (suites.length) {
    texte.push('**Next payments**');
    const liens = await Promise.all(suites.map((l) => lienAbonnement(l.abonnement!)));
    texte.push(suites.map((l, i) => `- ${md(l.title)}: ${phraseSuite(l.plan!, v.currency, tz)}. [${l.plan!.installments_left === null ? 'Manage or cancel' : 'Update your card'}](${liens[i]})`).join('\n'));
  }
  const fichiers = lignes.flatMap((l) => (l.status === 'paid' ? l.grants.files ?? [] : []));
  if (fichiers.length) {
    texte.push('**Your files**');
    texte.push(fichiers.map((f) => `- [${md(f.name)}](${f.url.replace(/[()\s]/g, (c) => encodeURIComponent(c).replace('(', '%28').replace(')', '%29'))})`).join('\n'));
  }
  if (v.user_id && lignes.some((l) => l.status === 'paid' && (l.grants.whole_space || l.grants.courses?.length))) {
    const { lien } = await creerJetonConnexion(v.user_id, VALIDITE_BIENVENUE_MS);
    texte.push('**Your access**');
    texte.push(`[Open the members area](${siteUrl()}/connexion/lien?t=${lien})`);
    texte.push(`This link works once, for 72 hours. After that, log in with {{email}} at ${siteUrl()}/connexion.`);
  }
  const { emailSupport } = await marque();
  if (emailSupport) texte.push(`Questions about your order? Write to ${emailSupport}.`);

  const r = await envoyerEmailAuContact(v.contact_id, {
    subject: `${v.receipt_sent_at ? 'Your updated receipt' : 'Your receipt'} for order #${v.number}`,
    preview: lignes.map((l) => l.title).join(', ').slice(0, 140),
    body_md: texte.join('\n\n'), kind: 'transactional', ref_id: saleId, cle: `ventes.recu:${saleId}:${lignes.length}`,
  });
  // Un envoi raté est repris par le module Messages, avec le même texte : pas de nouvel essai d'ici.
  // receipt_sent_at ne se pose que sur un envoi réel ; le compte des lignes évite de refaire un reçu refusé d'avance.
  await q(`update sales set receipt_items = $2, receipt_sent_at = case when $3 then now() else receipt_sent_at end where id = $1`, [saleId, lignes.length, r.statut === 'sent']);
}

/** Le paiement d'un abonnement a échoué : dit quand on réessaiera, et donne le lien pour changer de carte. */
export async function envoyerEchec(a: { id: string; contact_id: string; titre: string; montant_cents: number; devise: string }, prochain: Date | null, cle: string): Promise<void> {
  const lien = await lienAbonnement(a.id);
  await envoyerEmailAuContact(a.contact_id, {
    subject: 'Your payment didn’t go through', preview: `Update your card to keep ${a.titre}.`, kind: 'transactional', ref_id: a.id, cle: `ventes.echec:${cle}`,
    body_md: [
      'Hi {{first_name|there}},',
      `Your payment of ${montant(a.montant_cents, a.devise)} for **${md(a.titre)}** didn’t go through.`,
      prochain ? `We’ll try again on ${jourDe(prochain.toISOString(), fuseau())}. To keep your access, update your card before then.` : 'To keep your access, update your card now.',
      `[Update my card](${lien})`,
    ].join('\n\n'),
  });
}

/** L'abonnement est arrêté (dernier essai manqué, ou résiliation). */
export async function envoyerArret(a: { id: string; contact_id: string; titre: string }, impaye: boolean): Promise<void> {
  await envoyerEmailAuContact(a.contact_id, {
    subject: `Your subscription to ${a.titre} has ended`, kind: 'transactional', ref_id: a.id, cle: `ventes.arret:${a.id}`,
    body_md: [
      'Hi {{first_name|there}},',
      impaye ? `We couldn’t collect your payment for **${md(a.titre)}**, so your subscription and the access that came with it have ended.` : `Your subscription to **${md(a.titre)}** has ended. You won’t be charged again.`,
    ].join('\n\n'),
  });
}
