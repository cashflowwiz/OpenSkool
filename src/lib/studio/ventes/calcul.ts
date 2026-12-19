// Le calcul d'une commande : ce qui se paie aujourd'hui, puis quoi et quand. Des fonctions pures, partagées par le
// récapitulatif affiché (navigateur) et par le serveur, qui refait toujours le calcul avec les prix relus en base.
//
// - Essai gratuit : rien du prix aujourd'hui, seulement les frais de départ ; le premier paiement tombe à la fin.
// - Coupon : il baisse le prix, jamais les frais de départ. « Récurrent », il baisse chaque paiement ; sinon, le
//   premier vrai paiement seulement (celui d'après l'essai, s'il y en a un).
// - Coupon d'un montant fixe : il se répartit une seule fois sur les lignes visées, dans l'ordre (l'offre principale
//   d'abord), sans jamais descendre sous zéro.
import { montant } from '../argent';

export type Intervalle = 'day' | 'week' | 'month' | 'year';

export interface PrixVente {
  id: string;
  offer_id: string;
  offre: string;
  label: string;
  type: 'one_time' | 'subscription' | 'payment_plan';
  amount_cents: number;
  currency: string;
  interval: Intervalle | null;
  interval_count: number;
  installments: number | null;
  trial_days: number;
  setup_fee_cents: number;
}

export interface CouponVente {
  code: string;
  kind: 'percent' | 'fixed';
  /** percent : 0 à 100 ; fixed : en centimes. */
  value: number;
  currency: string | null;
  offer_ids: string[];
  recurring: boolean;
}

export type Role = 'main' | 'bump' | 'upsell' | 'downsell';

/** Les paiements à venir d'un abonnement ou d'un paiement en plusieurs fois. */
export interface Suite {
  /** Le montant de chaque paiement à venir, remise récurrente déduite. */
  amount_cents: number;
  interval: Intervalle;
  interval_count: number;
  /** La remise du seul prochain paiement. */
  next_discount_cents: number;
  /** Date ISO du prochain paiement. */
  first_at: string;
  /** Paiement en plusieurs fois : le total, et ce qui reste après aujourd'hui. */
  installments_total: number | null;
  installments_left: number | null;
  trial: boolean;
}

export interface LigneCalculee {
  prix: PrixVente;
  role: Role;
  titre: string;
  /** Avant remise : prix (sauf essai) et frais de départ. */
  brut_cents: number;
  frais_cents: number;
  remise_cents: number;
  /** Payé aujourd'hui. */
  aujourdhui_cents: number;
  suite: Suite | null;
}

export interface Calcul {
  lignes: LigneCalculee[];
  devise: string;
  remise_cents: number;
  total_cents: number;
  /** Le coupon a-t-il baissé un paiement, aujourd'hui ou plus tard ? */
  coupon_utile: boolean;
  /** Une carte est nécessaire : quelque chose se paie aujourd'hui ou plus tard. */
  carte: boolean;
}

// Ajoute n fois l'intervalle. Le 31 d'un mois court devient son dernier jour (comme les périodes de Stripe).
export function ajouterIntervalle(depuis: Date, intervalle: Intervalle, nombre: number): Date {
  const d = new Date(depuis);
  if (intervalle === 'day') { d.setUTCDate(d.getUTCDate() + nombre); return d; }
  if (intervalle === 'week') { d.setUTCDate(d.getUTCDate() + 7 * nombre); return d; }
  const jour = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (intervalle === 'year' ? 12 : 1) * nombre);
  const dernier = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(jour, dernier));
  return d;
}

const visee = (c: CouponVente, p: PrixVente) =>
  (c.offer_ids.length === 0 || c.offer_ids.includes(p.offer_id)) && (c.kind === 'percent' || !c.currency || c.currency === p.currency);

export function calculer(choix: { prix: PrixVente; role: Role }[], coupon: CouponVente | null, maintenant: Date): Calcul {
  let resteFixe = coupon?.kind === 'fixed' ? Math.round(coupon.value) : 0;
  let utile = false;
  const lignes = choix.map(({ prix: p, role }): LigneCalculee => {
    // La remise sur le prix, pour un paiement.
    let remise = 0;
    if (coupon && visee(coupon, p)) {
      if (coupon.kind === 'percent') remise = Math.min(p.amount_cents, Math.round((p.amount_cents * coupon.value) / 100));
      else { remise = Math.min(p.amount_cents, resteFixe); resteFixe -= remise; }
    }
    if (remise > 0) utile = true;
    const titre = p.label && p.label !== p.offre ? `${p.offre} (${p.label})` : p.offre;
    if (p.type === 'one_time' || !p.interval) {
      return { prix: p, role, titre, brut_cents: p.amount_cents, frais_cents: 0, remise_cents: remise, aujourdhui_cents: p.amount_cents - remise, suite: null };
    }
    const essai = p.trial_days > 0;
    const frais = p.setup_fee_cents;
    const brut = (essai ? 0 : p.amount_cents) + frais;
    const remiseAuj = essai ? 0 : remise;
    const premier = essai ? ajouterIntervalle(maintenant, 'day', p.trial_days) : ajouterIntervalle(maintenant, p.interval, p.interval_count);
    const total = p.type === 'payment_plan' ? p.installments ?? 2 : null;
    return {
      prix: p, role, titre, brut_cents: brut, frais_cents: frais, remise_cents: remiseAuj, aujourdhui_cents: brut - remiseAuj,
      suite: {
        amount_cents: coupon?.recurring ? p.amount_cents - remise : p.amount_cents,
        interval: p.interval, interval_count: p.interval_count,
        next_discount_cents: essai && !coupon?.recurring ? remise : 0,
        first_at: premier.toISOString(),
        installments_total: total, installments_left: total === null ? null : essai ? total : total - 1,
        trial: essai,
      },
    };
  });
  const total = lignes.reduce((s, l) => s + l.aujourdhui_cents, 0);
  return {
    lignes, devise: choix[0]?.prix.currency ?? 'USD',
    remise_cents: lignes.reduce((s, l) => s + l.remise_cents, 0), total_cents: total, coupon_utile: utile,
    carte: total > 0 || lignes.some((l) => l.suite !== null && l.suite.amount_cents > 0),
  };
}

// ── Les mots du récapitulatif, les mêmes à l'écran, sur la page du prestataire, dans le reçu et dans la preuve d'accord ──

export const jourDe = (iso: string, fuseau = 'UTC'): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: fuseau, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));

export const chaque = (intervalle: string, nombre: number): string => (nombre === 1 ? `every ${intervalle}` : `every ${nombre} ${intervalle}s`);

// « $49 every month from Jan 16, 2027, until you cancel », « 2 more payments of $97, every month from Jan 16, 2027 ».
export function phraseSuite(s: Suite, devise: string, fuseau = 'UTC'): string {
  const quand = jourDe(s.first_at, fuseau);
  const m = montant(s.amount_cents, devise);
  const rythme = chaque(s.interval, s.interval_count);
  const remise = s.next_discount_cents > 0 ? ` (${montant(s.amount_cents - s.next_discount_cents, devise)} for the first one)` : '';
  if (s.installments_left !== null) {
    return s.installments_left === 1
      ? `1 more payment of ${montant(s.amount_cents - s.next_discount_cents, devise)} on ${quand}`
      : `${s.installments_left} ${s.trial ? '' : 'more '}payments of ${m}${remise}, ${rythme} from ${quand}`;
  }
  return `${m} ${rythme} from ${quand}${remise}, until you cancel`;
}

// Le prix d'une option, en une ligne : « $49/month », « 3 payments of $97, every month », « $1 today, then … ».
export function phrasePrix(p: PrixVente): string {
  const m = montant(p.amount_cents, p.currency);
  let s = p.amount_cents === 0 ? 'Free' : m;
  if (p.type === 'subscription' && p.interval) s = p.interval_count === 1 ? `${m}/${p.interval}` : `${m} ${chaque(p.interval, p.interval_count)}`;
  if (p.type === 'payment_plan' && p.interval) s = `${p.installments} payments of ${m}, ${chaque(p.interval, p.interval_count)}`;
  const plus = [
    p.type !== 'one_time' && p.trial_days > 0 ? `${p.trial_days}-day free trial` : '',
    p.type !== 'one_time' && p.setup_fee_cents > 0 ? `${montant(p.setup_fee_cents, p.currency)} setup fee` : '',
  ].filter(Boolean);
  return plus.length ? `${s}, ${plus.join(', ')}` : s;
}

// Ce que l'acheteur accepte en payant : le renouvellement de ses abonnements, et sa carte gardée pour les offres en un
// clic. Vide quand rien ne suit le paiement.
export function phraseAccord(c: Calcul, opts: { offresSuivantes: boolean; fuseau?: string }): string {
  const morceaux: string[] = [];
  for (const l of c.lignes) {
    if (!l.suite || l.suite.amount_cents === 0) continue;
    morceaux.push(l.suite.installments_left !== null
      ? `your card will be charged automatically for ${l.titre}: ${phraseSuite(l.suite, c.devise, opts.fuseau)}`
      : `${l.titre} renews automatically: ${phraseSuite(l.suite, c.devise, opts.fuseau)}`);
  }
  if (opts.offresSuivantes && c.carte) {
    morceaux.push('your card is saved so you can add the next offers to this order in one click. Nothing more is charged unless you click to accept');
  }
  return morceaux.length ? `By placing this order, you agree that ${morceaux.join(', and that ')}.` : '';
}

// Le texte du bouton de paiement quand la page n'en donne pas.
export function texteBouton(c: Calcul): string {
  if (c.total_cents > 0) return `Pay ${montant(c.total_cents, c.devise)}`;
  return c.lignes.some((l) => l.suite?.trial) ? 'Start my free trial' : c.carte ? 'Complete my order' : 'Get access';
}
