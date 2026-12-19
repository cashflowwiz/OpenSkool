// Les événements de Stripe et de Whop qui concernent les ventes du studio. Leurs adresses (/api/paiements/stripe et
// /api/paiements/whop) sont aussi celles de l'espace membre : ce module ne prend que ce qu'il reconnaît, et rend null
// pour tout le reste, qui suit le chemin d'avant, inchangé.
//
// Un événement n'est qu'un signal : chaque état est relu chez le prestataire, donc un doublon ou un ordre inversé ne
// change rien. Une erreur répond 500, et il renvoie l'événement.
import 'server-only';
import { createHash } from 'node:crypto';
import { q, one } from '../../db';
import { lireReglage } from '../../reglages';
import { verifierStripe } from '../../paiements/stripe';
import { verifierWhop } from '../../paiements/whop';
import { libererEvenement, noterEvenement, reserverEvenement } from '../../paiements/commandes';
import { renouveler, synchroniserAbonnement } from './abonnements';
import { finaliserSession } from './caisse';
import { estObj, idDe, txt, type Obj } from './fournisseurs/stripe-api';
import type { IdFournisseur } from './fournisseurs/types';
import { estPageWhop, rattacherPaiement } from './fournisseurs/whop';
import { lireWhop } from './fournisseurs/whop-api';
import { estUuid } from './lecture';
import { synchroniserLitige, synchroniserRemboursements } from './remboursements';

type Affaire = { type: 'session' | 'abonnement' | 'remboursement' | 'litige'; id: string } | { type: 'rien' } | null;

const sousObjet = (o: Obj, cle: string): Obj => (estObj(o[cle]) ? (o[cle] as Obj) : {});

// À qui est cet événement ? null : pas aux ventes du studio.
async function trouver(type: string, o: Obj): Promise<Affaire> {
  const client = idDe(o.customer);
  // Le client Stripe est créé pour un seul passage en caisse : il suffit à reconnaître nos paiements.
  const aNous = async () => Boolean(client && (await one(`select 1 from checkouts where customer_ref = $1 and provider = 'stripe'`, [client])));
  if (type.startsWith('checkout.session.')) {
    const id = txt(o.id);
    const connu = id && (await one(`select 1 from checkouts where session_ref = $1 union all select 1 from sale_items where session_ref = $1`, [id]));
    if (connu) return { type: 'session', id };
    // Une page fermée puis remplacée : sa vente est à nous, mais il n'y a plus rien à en faire.
    const vente = sousObjet(o, 'metadata').sale;
    return estUuid(vente) && (await one(`select 1 from sales where id = $1`, [vente])) ? { type: 'rien' } : null;
  }
  if (type.startsWith('customer.subscription.') || type.startsWith('invoice.')) {
    const facture = type.startsWith('invoice.');
    const ref = facture ? idDe(o.subscription) : txt(o.id);
    if (!ref) return (await aNous()) ? { type: 'rien' } : null;
    const a = await one<{ id: string }>(`select id from subscriptions where provider_ref = $1`, [ref]);
    if (a) return { type: 'abonnement', id: a.id };
    // L'abonnement vient d'être créé et son identifiant n'est pas encore écrit ici.
    const notre = (facture ? sousObjet(sousObjet(o, 'subscription_details'), 'metadata') : sousObjet(o, 'metadata')).subscription;
    if (estUuid(notre) && (await one(`select 1 from subscriptions where id = $1 and provider_ref is null`, [notre]))) {
      await q(`update subscriptions set provider_ref = $2, sync_error = null where id = $1 and provider_ref is null`, [notre, ref]);
      return { type: 'abonnement', id: notre };
    }
    return (await aNous()) ? { type: 'rien' } : null;
  }
  if (type === 'charge.refunded' || type.startsWith('charge.dispute.')) {
    const intention = idDe(o.payment_intent);
    const id = type === 'charge.refunded' ? intention : txt(o.id);
    if (!intention || !id) return null;
    const vente = sousObjet(o, 'metadata').sale;
    const connu = (await one(`select 1 from charges where provider_ref = $1`, [intention])) || (estUuid(vente) && (await one(`select 1 from sales where id = $1`, [vente]))) || (await aNous());
    return connu ? { type: type === 'charge.refunded' ? 'remboursement' : 'litige', id: type === 'charge.refunded' ? intention : id } : null;
  }
  return null;
}

/** Traite l'événement s'il concerne les ventes ; null s'il faut le laisser à l'espace membre (signature non valable comprise). */
export async function recevoirStripeVentes(corps: string, signature: string | null): Promise<{ statut: number; corps: Obj } | null> {
  const secret = await lireReglage('STRIPE_WEBHOOK_SECRET');
  if (!secret || corps.length > 500_000 || verifierStripe(corps, signature, secret)) return null;
  let j: unknown;
  try { j = JSON.parse(corps); } catch { return null; }
  if (!estObj(j) || !estObj(j.data) || !estObj(j.data.object)) return null;
  const type = txt(j.type), idEv = txt(j.id);
  if (!type || !idEv) return null;
  const affaire = await trouver(type, j.data.object);
  if (!affaire) return null;

  return traiter('stripe', idEv, type, affaire);
}

// Fait ce que l'événement demande, une seule fois.
async function traiter(provider: IdFournisseur, idEv: string, type: string, affaire: NonNullable<Affaire>): Promise<{ statut: number; corps: Obj }> {
  const trace = createHash('sha256').update(`ventes:${provider}:${idEv}`).digest('hex');
  if (!(await reserverEvenement(trace, `ventes:${type}`, null))) return { statut: 200, corps: { recu: true, doublon: true } };
  try {
    if (affaire.type === 'session') await finaliserSession(affaire.id);
    if (affaire.type === 'abonnement') { if (provider === 'stripe') await synchroniserAbonnement(affaire.id); else await renouveler(affaire.id); }
    // Le paiement n'est pas encore écrit ici (événements dans le désordre) : le prestataire renverra.
    if (affaire.type === 'remboursement' && !(await synchroniserRemboursements(affaire.id))) throw new Error('Refund received before its payment.');
    if (affaire.type === 'litige' && !(await synchroniserLitige(affaire.id, provider))) throw new Error('Dispute received before its payment.');
    await noterEvenement(trace, `ventes:${type}`, null, true);
    return { statut: 200, corps: { recu: true } };
  } catch (e) {
    await libererEvenement(trace);
    throw e;
  }
}

// ── Whop ────────────────────────────────────────────────────────────────────────────────────────────────────

// Nos paiements portent la vente dans leurs métadonnées. Un paiement que la base connaît déjà se reconnaît à sa référence.
async function trouverWhop(type: string, o: Obj): Promise<Affaire> {
  const id = txt(o.id);
  const aNous = async (debit: string | null) => Boolean(debit && (await one(`select 1 from charges c join sales s on s.id = c.sale_id where c.provider_ref = $1 and s.provider = 'whop'`, [debit])));
  if (type.startsWith('payment.') || type.startsWith('setup_intent.')) {
    if (!id) return null;
    // Le détail d'un paiement n'est pas toujours dans l'événement : il se relit quand la clé est là.
    const m = estObj(o.metadata) ? o.metadata : await metadonnees(id);
    if (!estUuid(m.sale) || !(await one(`select 1 from sales where id = $1 and provider = 'whop'`, [m.sale]))) return null;
    if (estPageWhop(m.page)) {
      await rattacherPaiement(m.page, txt(m.attempt) ?? '', id);
      return { type: 'session', id: m.page };
    }
    return estUuid(m.subscription) && type === 'payment.succeeded' ? { type: 'abonnement', id: m.subscription } : { type: 'rien' };
  }
  if (type.startsWith('refund.')) {
    const debit = idDe(o.payment) ?? txt(o.payment_id);
    return (await aNous(debit)) ? { type: 'remboursement', id: debit! } : null;
  }
  if (type.startsWith('dispute.')) return id && (await aNous(idDe(o.payment) ?? txt(o.payment_id))) ? { type: 'litige', id } : null;
  return null;
}
async function metadonnees(id: string): Promise<Obj> {
  if (!(await lireReglage('WHOP_API_KEY'))) return {};
  const o = await lireWhop(`/${id.startsWith('sint_') ? 'setup_intents' : 'payments'}/${encodeURIComponent(id)}`);
  return estObj(o.metadata) ? o.metadata : {};
}

/** Le pendant de recevoirStripeVentes : null pour tout ce qui n'est pas une vente du studio. */
export async function recevoirWhopVentes(corps: string, entetes: Headers): Promise<{ statut: number; corps: Obj } | null> {
  const secret = await lireReglage('WHOP_WEBHOOK_SECRET');
  if (!secret || corps.length > 300_000 || verifierWhop(corps, entetes, secret)) return null;
  let j: unknown;
  try { j = JSON.parse(corps); } catch { return null; }
  if (!estObj(j) || !estObj(j.data)) return null;
  const type = txt(j.type) ?? txt(j.action), idEv = entetes.get('webhook-id') ?? txt(j.id);
  if (!type || !idEv) return null;
  const affaire = await trouverWhop(type, j.data);
  return affaire ? traiter('whop', idEv, type, affaire) : null;
}
