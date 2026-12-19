'use server';
// Les gestes d'un acheteur : passer commande, appliquer un coupon, répondre à une offre, gérer son abonnement. Tout ce
// qui arrive du navigateur n'est qu'un choix ; les prix, les droits et l'état se relisent en base (src/lib/studio/ventes).
// Ces actions rendent une adresse et le navigateur s'y rend lui-même : la page du prestataire peut être hors du site, et la
// politique de sécurité n'autorise aucun formulaire à y mener.
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { utilisateurCourant } from '@/lib/auth';
import { ipDe, limiter, normaliserEmail } from '@/lib/securite';
import { affilieCourant } from '@/lib/studio/affiliation/suivi';
import { PAYS } from '@/lib/studio/tunnels/pays';
import { assurerVisiteur, contactCourant, provenanceCourante, reconnaitreContact, visiteurCourant } from '@/lib/studio/tunnels/visiteur';
import type { CouponVente } from '@/lib/studio/ventes/calcul';
import { calculerChoix, passerCommande, type Adresse } from '@/lib/studio/ventes/caisse';
import { changerCarteEssai, lireAbonnement, pageCarte, payerRetard, resilierAbonnement } from '@/lib/studio/ventes/abonnements';
import { noterRefus } from '@/lib/studio/ventes/confirmation';
import { ErreurVente, estCarteEssai } from '@/lib/studio/ventes/fournisseurs/types';
import { lirePageWhop, payerPageWhop } from '@/lib/studio/ventes/fournisseurs/whop';
import { caisseCourante, poserCaisse } from '@/lib/studio/ventes/jeton';
import { estUuid, lireCoupon, lireEtapeVente, normaliserCode } from '@/lib/studio/ventes/lecture';
import { accepterOffre, payerLigneEssai, refuserOffre } from '@/lib/studio/ventes/offre';
import { abonnementDuLien } from '@/lib/studio/ventes/recu';
import { q } from '@/lib/db';

export type Reponse = { url: string } | { erreur: string; champ?: string; recharger?: boolean; carte?: boolean };

const TROP = 'Too many attempts. Try again in a few minutes.';
const RATE = 'Something went wrong. You haven’t been charged. Try again in a moment.';
const objet = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const texte = (v: unknown, max = 200): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max) : '');

export async function commander(entree: unknown): Promise<Reponse> {
  const e = objet(entree), h = await headers();
  if (!(await limiter(`commande-ip:${ipDe(h)}`, 30, 600))) return { erreur: TROP };
  if (!estUuid(e.etape) || !estUuid(e.prix) || !Number.isInteger(e.total)) return { erreur: 'This page has changed. Reload it and try again.', recharger: true };
  const email = normaliserEmail(texte(e.email, 254));
  if (email && !(await limiter(`commande-email:${email}`, 12, 600))) return { erreur: TROP };
  const a = objet(e.adresse);
  const pays = PAYS.find((p) => p.code === a.country)?.code ?? '';
  const adresse: Adresse = { line1: texte(a.line1), line2: texte(a.line2), city: texte(a.city, 120), zip: texte(a.zip, 20), state: texte(a.state, 120), country: pays };
  try {
    const [avant, contact, affilieId, provenance, moi, visiteur] = await Promise.all([caisseCourante(), contactCourant(), affilieCourant(), provenanceCourante(), utilisateurCourant(), visiteurCourant()]);
    const r = await passerCommande({
      etapeId: e.etape, cle: texte(e.cle, 64), prixId: e.prix, bumps: Array.isArray(e.bumps) ? e.bumps.filter(estUuid).slice(0, 20) : [],
      code: texte(e.code, 60) || null, total: e.total as number, email: email ?? '', prenom: texte(e.prenom, 80), nom: texte(e.nom, 80), adresse,
      carteEssai: estCarteEssai(e.carte) ? e.carte : undefined,
    }, { contact, affilieId, touch: provenance?.p ?? null, avant, visiteur, admin: moi?.vraiAdmin === true });
    if (!r.ok) return { erreur: r.erreur, champ: r.champ, recharger: r.recharger };
    if (r.jeton) await poserCaisse(r.jeton);
    if (r.contact) {
      await assurerVisiteur();
      await reconnaitreContact(r.contact, r.nouveau ? null : { first_name: texte(e.prenom, 80), last_name: texte(e.nom, 80) || null });
    }
    return { url: r.url };
  } catch (err) {
    console.error('[ventes]', (err as Error).message);
    return { erreur: RATE };
  }
}

/** Vérifie un code et rend ce qu'il faut pour recalculer le total à l'écran ; il sera revérifié à l'achat. */
export async function appliquerCoupon(etape: unknown, prix: unknown, bumps: unknown, saisie: unknown): Promise<{ coupon: CouponVente } | { erreur: string }> {
  if (!(await limiter(`coupon-ip:${ipDe(await headers())}`, 20, 600))) return { erreur: TROP };
  const code = normaliserCode(saisie);
  const e = estUuid(etape) ? await lireEtapeVente(etape) : null;
  if (!code || !e || !estUuid(prix)) return { erreur: 'This code isn’t valid.' };
  const r = await calculerChoix(e.prix, prix, Array.isArray(bumps) ? bumps.filter(estUuid) : [], code);
  if (!r) return { erreur: 'This offer has changed. Reload the page and try again.' };
  if (r.refusCoupon) return { erreur: r.refusCoupon };
  const c = await lireCoupon(q, code);
  if ('refus' in c) return { erreur: c.refus };
  return { coupon: { code: c.code, kind: c.kind, value: c.value, currency: c.currency, offer_ids: c.offer_ids, recurring: c.recurring } };
}

export async function accepter(etape: unknown, prix: unknown, montantVu: unknown, autreCarte: unknown): Promise<Reponse> {
  if (!(await limiter(`offre-ip:${ipDe(await headers())}`, 60, 600))) return { erreur: TROP };
  if (!estUuid(etape) || !estUuid(prix) || !Number.isInteger(montantVu)) return { erreur: 'This page has changed. Reload it and try again.', recharger: true };
  try {
    const r = await accepterOffre(etape, await caisseCourante(), { prixId: prix, montantVu: montantVu as number, autreCarte: autreCarte === true, admin: (await utilisateurCourant())?.vraiAdmin === true });
    return r.ok ? { url: r.url } : { erreur: r.erreur, carte: r.carte, recharger: r.recharger };
  } catch (err) {
    console.error('[ventes]', (err as Error).message);
    return { erreur: 'We couldn’t confirm the payment. Try again: you won’t be charged twice.' };
  }
}

export async function refuser(etape: unknown): Promise<Reponse> {
  if (!estUuid(etape)) return { erreur: 'This page has changed. Reload it and try again.' };
  const r = await refuserOffre(etape, await caisseCourante());
  return r.ok ? { url: r.url } : { erreur: r.erreur };
}

export async function payerLigne(ligne: unknown, carte: unknown): Promise<Reponse> {
  if (!estUuid(ligne) || !estCarteEssai(carte)) return { erreur: 'Enter a test card number.', champ: 'carte' };
  if (!(await limiter(`offre-ip:${ipDe(await headers())}`, 60, 600))) return { erreur: TROP };
  try {
    const r = await payerLigneEssai(ligne, await caisseCourante(), carte);
    return r.ok ? { url: r.url } : { erreur: r.erreur };
  } catch (err) {
    if (err instanceof ErreurVente) return { erreur: err.message };
    console.error('[ventes]', (err as Error).message);
    return { erreur: RATE };
  }
}

/** La page de paiement Whop : encaisse avec le jeton que son formulaire a rendu. `secret` : la banque demande une étape. */
export async function payerWhop(session: unknown, jeton: unknown): Promise<{ url: string } | { secret: string } | { erreur: string }> {
  if (!(await limiter(`paiement-ip:${ipDe(await headers())}`, 30, 600))) return { erreur: TROP };
  const p = await lirePageWhop(session);
  if (!p || typeof jeton !== 'string' || !/^[A-Za-z0-9_-]{8,400}$/.test(jeton)) return { erreur: 'This page has changed. Reload it and try again.' };
  try {
    const e = await payerPageWhop(p.id, jeton);
    if (e.etat === 'action') return { secret: e.secret };
    if (e.etat !== 'refuse') return { url: `/paiement/retour?session_id=${p.id}` };
    if (!p.subscription_id) await noterRefus(p.sale_id, e.message, { montant: p.amount_cents, kind: p.sale_item_id ? 'upsell' : 'initial' });
    return { erreur: e.message };
  } catch (err) {
    if (err instanceof ErreurVente) return { erreur: err.message };
    console.error('[ventes whop]', (err as Error).message);
    return { erreur: 'We couldn’t confirm the payment. Try again: you won’t be charged twice.' };
  }
}

// ── L'abonnement, par le lien personnel reçu par e-mail ─────────────────────────────────────────────────────
async function monAbonnement(jeton: unknown) {
  if (!(await limiter(`abonnement-ip:${ipDe(await headers())}`, 60, 600))) return null;
  const id = await abonnementDuLien(jeton);
  return id ? lireAbonnement(id) : null;
}
const INCONNU = 'This link has expired. Use the one in your latest email.';

async function tenter(fn: () => Promise<Reponse>): Promise<Reponse> {
  try { return await fn(); } catch (err) {
    if (err instanceof ErreurVente) { const page = (err as { page?: string }).page; return page ? { url: page } : { erreur: err.message }; }
    console.error('[ventes]', (err as Error).message);
    return { erreur: 'Something went wrong. Try again in a moment.' };
  }
}

/** Ouvre la page du prestataire pour changer de carte. */
export async function ouvrirCarte(jeton: string): Promise<Reponse> {
  const a = await monAbonnement(jeton);
  if (!a) return { erreur: INCONNU };
  return tenter(async () => {
    const url = await pageCarte(a, `/paiement/abonnement?t=${encodeURIComponent(jeton)}`);
    return url ? { url } : { erreur: 'This card can’t be updated here.' };
  });
}
export async function nouvelleCarteEssai(jeton: string, carte: unknown): Promise<Reponse> {
  const a = await monAbonnement(jeton);
  if (!a) return { erreur: INCONNU };
  if (!estCarteEssai(carte)) return { erreur: 'Enter a test card number.', champ: 'carte' };
  return tenter(async () => { await changerCarteEssai(a, carte); return { url: `/paiement/abonnement?t=${encodeURIComponent(jeton)}&carte=ok` }; });
}
export async function payerMaintenant(jeton: string): Promise<Reponse> {
  const a = await monAbonnement(jeton);
  if (!a) return { erreur: INCONNU };
  return tenter(async () => { await payerRetard(a); return { url: `/paiement/abonnement?t=${encodeURIComponent(jeton)}` }; });
}
/** Le client résilie lui-même un abonnement ; un paiement en plusieurs fois reste dû. */
export async function resilierMoi(f: FormData): Promise<void> {
  const jeton = String(f.get('t') ?? '');
  const a = await monAbonnement(jeton);
  if (a && a.installments_total === null) await tenter(async () => { await resilierAbonnement(a.id, 'periode'); return { url: '' }; });
  redirect(`/paiement/abonnement?t=${encodeURIComponent(jeton)}`);
}
