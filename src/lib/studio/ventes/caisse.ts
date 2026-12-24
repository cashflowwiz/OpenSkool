// Le passage en caisse : le bon de commande envoyé devient une vente en attente, puis un paiement.
//
// Rien de ce que le navigateur envoie n'est cru, sauf des choix : le prix, les bumps, le coupon et les montants sont
// relus et recalculés ici. Le total affiché est renvoyé par le formulaire dans un seul but : si un prix a changé entre
// l'affichage et l'envoi, on ne débite pas un montant que l'acheteur n'a pas vu.
//
// Un formulaire porte une clé (form_key) : envoyé deux fois, il retombe sur le même passage. La vente en attente
// réserve sa place (offre limitée, coupon compté) le temps du paiement, sous le verrou des offres et du coupon.
import 'server-only';
import { createHmac, randomUUID } from 'node:crypto';
import { q, one, tx } from '../../db';
import { empreinte, normaliserEmail } from '../../securite';
import { fuseau } from '../../config';
import { contactParEmail, enregistrerContact, type Contact, type Provenance } from '../contacts';
import { delaiPasse, premierPassage } from '../tunnels/visiteur';
import { montant } from '../argent';
import { calculer, phraseAccord, type Calcul } from './calcul';
import { carteChangee } from './abonnements';
import { confirmerLigne, confirmerVente, noterRefus, planifierDans } from './confirmation';
import { fournisseurActif, fournisseurVentes } from './fournisseurs';
import { FERME } from './fournisseurs/essai';
import { ErreurVente, type CarteEssai, type IdFournisseur } from './fournisseurs/types';
import type { Caisse } from './jeton';
import { estUuid, lireCoupon, lireEtapeVente, normaliserCode, offresDuTunnel, placesPrises, type PrixEtape, type Requete } from './lecture';
import { allerApres } from './parcours';

// Stripe garde une page de paiement ouverte au moins 30 minutes ; la réservation dure un peu plus.
const OUVERTURE_MIN = 35, RESERVATION_MIN = 45;
const minutes = (n: number) => new Date(Date.now() + n * 60_000);
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export interface Adresse { line1: string; line2: string; city: string; zip: string; state: string; country: string }

export interface Commande {
  etapeId: string;
  cle: string;
  prixId: string;
  bumps: string[];
  code: string | null;
  total: number;
  email: string;
  prenom: string;
  nom: string;
  adresse: Adresse | null;
  carteEssai?: CarteEssai;
}
export interface Visiteur {
  contact: Contact | null;
  affilieId: string | null;
  touch: Provenance | null;
  /** Le passage en caisse déjà ouvert sur ce navigateur. */
  avant: Caisse | null;
  /** L'identifiant du visiteur : il dit quand son délai a commencé, dans un tunnel à durée limitée. */
  visiteur?: string | null;
  /** Un administrateur peut essayer une étape pas encore publiée. */
  admin?: boolean;
}
export type Issue =
  | { ok: true; url: string; jeton: string | null; contact: Contact | null; nouveau: boolean }
  | { ok: false; erreur: string; champ?: string; recharger?: boolean };

const refus = (erreur: string, champ?: string): Issue => ({ ok: false, erreur, champ });
const ENCORE = 'Your payment is still being processed. Wait a moment before trying again.';

// Le jeton du cookie se recalcule depuis la clé du formulaire et l'identifiant du passage (qui ne sort pas du serveur) :
// deux envois du même formulaire posent le même cookie, dans n'importe quel ordre.
const jetonDe = (caisseId: string, cle: string) => createHmac('sha256', caisseId).update(cle).digest('base64url');

/** Le calcul d'un choix, avec les prix relus en base. */
export async function calculerChoix(prix: PrixEtape[], prixId: string, bumps: string[], code: string | null, r: Requete = q, opts: { verrouiller?: boolean; saufVente?: string | null } = {}): Promise<{ calcul: Calcul; choisis: PrixEtape[]; couponId: string | null; refusCoupon: string | null } | null> {
  const principal = prix.find((p) => p.role === 'main' && p.id === prixId);
  if (!principal) return null;
  const choisis = [principal, ...prix.filter((p) => p.role === 'bump' && bumps.includes(p.id))];
  if (bumps.some((b) => !choisis.some((c) => c.role === 'bump' && c.id === b))) return null;
  const lignes = choisis.map((p) => ({ prix: p, role: p.role }));
  const maintenant = new Date();
  if (!code) return { calcul: calculer(lignes, null, maintenant), choisis, couponId: null, refusCoupon: null };
  const c = await lireCoupon(r, code, opts);
  if ('refus' in c) return { calcul: calculer(lignes, null, maintenant), choisis, couponId: null, refusCoupon: c.refus };
  const calcul = calculer(lignes, c, maintenant);
  return { calcul, choisis, couponId: c.id, refusCoupon: calcul.coupon_utile ? null : 'This code doesn’t apply to this order.' };
}

export async function passerCommande(d: Commande, v: Visiteur): Promise<Issue> {
  const etape = await lireEtapeVente(d.etapeId);
  if (!etape || (!etape.ouverte && !v.admin) || etape.kind === 'upsell' || etape.kind === 'downsell') return refus('This page is no longer available.');
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(d.cle)) return refus('This page has expired. Reload it and try again.');
  const actif = await fournisseurActif();
  if (!actif.ouvert) return refus(FERME);

  const email = normaliserEmail(d.email);
  if (!email) return refus('Enter a valid email address.', 'email');
  const prenom = d.prenom.trim().slice(0, 80), nom = d.nom.trim().slice(0, 80);
  if (!prenom) return refus('Enter your first name.', 'prenom');
  const choix = await calculerChoix(etape.prix, d.prixId, d.bumps, null);
  if (!choix) return { ok: false, erreur: 'This offer has changed. Check it and try again.', recharger: true };
  const suites = await offresDuTunnel(etape.funnel_id);
  let adresse: Adresse | null = null;
  if (choix.choisis.some((p) => p.physique) || suites.physique) {
    adresse = d.adresse;
    if (!nom) return refus('Enter your last name.', 'nom');
    if (!adresse?.line1) return refus('Enter your address.', 'line1');
    if (!adresse.city) return refus('Enter your city.', 'city');
    if (!adresse.zip) return refus('Enter your postal code.', 'zip');
    if (!adresse.country) return refus('Choose your country.', 'country');
  }

  // Le même formulaire, déjà payé ou en train de l'être. Le délai du tunnel passé, une page de paiement encore ouverte se
  // ferme ; ce qui a été payé à temps reste acquis.
  const tard = await offreFinie(etape, v);
  const deja = await memeFormulaire(d, tard);
  if (deja) return deja;
  // Un autre passage resté ouvert sur ce navigateur (retour depuis la page de paiement) : il rend sa place, ou se
  // termine s'il vient d'être payé.
  if (v.avant && v.avant.status === 'open') {
    const fini = await abandonner(v.avant.id);
    if (fini) return fini;
  }
  if (tard) return refus('This offer has ended. Your order wasn’t placed and you haven’t been charged.');

  // Le contact : créé tout de suite s'il est nouveau ; un contact connu n'est complété qu'une fois la commande payée,
  // pour que personne ne renomme un client en tapant son adresse.
  const connu = await contactParEmail(email);
  const contact = connu ?? (await enregistrerContact({
    email, first_name: prenom, last_name: nom, source: etape.name, source_url: etape.chemin, touch: v.touch, affiliate_id: v.affilieId, unconfirmed: true,
  })).contact;

  const ouverte = await ouvrir({ d, etape, contact, nouveau: !connu, affilie: v.affilieId ?? contact.affiliate_id, actif, prenom, nom, adresse, offresSuivantes: suites.existe });
  if ('attente' in ouverte) return (await memeFormulaire(d)) ?? refus('This payment didn’t go through. Try again.');
  if ('erreur' in ouverte) return ouverte;
  const { caisseId, saleId, tentative, calcul, accord } = ouverte;
  const fin = async (): Promise<Issue> => ({ ok: true, url: await allerApres(saleId, etape.id), jeton: jetonDe(caisseId, d.cle), contact, nouveau: !connu });

  if (!calcul.carte) {
    await confirmerVente(saleId, { reference: null, montant_cents: 0 });
    return fin();
  }
  try {
    const r = await fournisseurVentes(actif.id).payer({
      venteId: saleId, caisseId, tentative, email, devise: calcul.devise, total_cents: calcul.total_cents,
      lignes: calcul.lignes.map((l) => ({ titre: l.titre, montant_cents: l.aujourdhui_cents })),
      garderCarte: suites.existe || calcul.lignes.some((l) => l.suite !== null && l.suite.amount_cents > 0),
      mention: accord, expire: minutes(OUVERTURE_MIN), retour: etape.chemin, carteEssai: d.carteEssai,
    });
    if (r.etat === 'paye') {
      await confirmerVente(saleId, { reference: r.reference, montant_cents: calcul.total_cents, client: r.client, moyen: r.moyen });
      return await fin();
    }
    if (r.etat === 'rediriger') {
      await q(`update checkouts set session_ref = $2, session_url = $3, busy_until = null where id = $1`, [caisseId, r.session, r.url]);
      return { ok: true, url: r.url, jeton: jetonDe(caisseId, d.cle), contact, nouveau: !connu };
    }
    await liberer(caisseId);
    await noterRefus(saleId, r.message, { montant: calcul.total_cents, kind: 'initial' });
    return refus(r.message, 'carte');
  } catch (e) {
    const payee = await one(`select 1 from sales where id = $1 and status = 'paid'`, [saleId]);
    if (payee) return fin();
    await liberer(caisseId);
    if (e instanceof ErreurVente) return refus(e.message, e.champ);
    console.error('[ventes]', (e as Error).message);
    return refus('The payment page didn’t open. You haven’t been charged. Try again in a moment.');
  }
}

// Le délai du tunnel est passé pour ce visiteur : même règle que l'affichage de la page (tunnels/publique.ts), qui ne
// ferme rien tant que l'étape de remplacement n'est pas publiée.
async function offreFinie(etape: { id: string; kind: string; funnel_id: string }, v: Visiteur): Promise<boolean> {
  const r = await one<{ delai: { days: number; redirect_step: string } | null }>(
    `select f.settings->'deadline' as delai from funnels f join funnel_steps r on r.id::text = f.settings->'deadline'->>'redirect_step' and r.published where f.id = $1`, [etape.funnel_id]);
  return Boolean(r?.delai) && delaiPasse(etape, r!.delai, await premierPassage(etape.funnel_id, v.visiteur ?? null, v.contact?.id ?? null));
}

// Le même formulaire envoyé deux fois (double clic, page rouverte) : attend l'envoi en cours et rend son résultat. Une
// page de paiement encore ouverte resservira si le choix n'a pas bougé ; sinon elle se ferme et le formulaire repart.
async function memeFormulaire(d: Commande, tard = false): Promise<Issue | null> {
  for (let i = 0; i < 40; i++) {
    const c = await one<{ id: string; status: string; sale_id: string; step_id: string | null; session_ref: string | null; session_url: string | null; provider: string; occupe: boolean; email: string; code: string | null; prix: string[] }>(
      `select c.id, c.status, c.sale_id, c.step_id, c.session_ref, c.session_url, c.provider, coalesce(c.busy_until > now(), false) as occupe, k.email, p.code,
         array(select price_id::text from sale_items where sale_id = c.sale_id) as prix
       from checkouts c join contacts k on k.id = c.contact_id left join coupons p on p.id = c.coupon_id where c.form_key = $1`, [d.cle]);
    if (!c) return null;
    const jeton = jetonDe(c.id, d.cle);
    if (c.status === 'paid') return { ok: true, url: await allerApres(c.sale_id, c.step_id), jeton, contact: null, nouveau: false };
    if (c.status !== 'open') return null;
    if (c.occupe) { await pause(500); continue; }
    const pareil = c.email === normaliserEmail(d.email) && c.code === normaliserCode(d.code) && [...c.prix].sort().join() === [d.prixId, ...d.bumps].sort().join();
    if (!tard && pareil && c.session_ref && c.session_url && (await fournisseurVentes(c.provider).pages?.lire(c.session_ref))?.etat === 'ouverte') return { ok: true, url: c.session_url, jeton, contact: null, nouveau: false };
    return abandonner(c.id, d.cle);
  }
  return refus(ENCORE);
}

// Ferme un passage encore ouvert et rend sa place. S'il vient d'être payé, rend la suite de sa commande.
async function abandonner(caisseId: string, cle?: string): Promise<Issue | null> {
  const c = await one<{ session_ref: string | null; sale_id: string; step_id: string | null; provider: string; occupe: boolean }>(
    `select session_ref, sale_id, step_id, provider, coalesce(busy_until > now(), false) as occupe from checkouts where id = $1 and status = 'open'`, [caisseId]);
  if (!c || c.occupe) return null;
  if (c.session_ref && (await fournisseurVentes(c.provider).pages?.fermer(c.session_ref)) === false) {
    const r = await finaliserSession(c.session_ref);
    if (r.etat === 'payee') return { ok: true, url: await allerApres(c.sale_id, c.step_id), jeton: cle ? jetonDe(caisseId, cle) : null, contact: null, nouveau: false };
    if (r.etat === 'en_cours') return refus(ENCORE);
  }
  await liberer(caisseId);
  return null;
}

// Le paiement n'aura pas lieu : la place réservée est rendue. Le même formulaire pourra rouvrir la même vente.
async function liberer(caisseId: string): Promise<void> {
  await q(`with c as (update checkouts set busy_until = null, session_ref = null, session_url = null where id = $1 and status = 'open' returning sale_id)
           , s as (update sales set status = 'failed', reserved_until = null where id in (select sale_id from c) and status = 'pending' returning id)
           update sale_items set status = 'failed', reserved_until = null where sale_id in (select id from s) and status = 'pending'`, [caisseId]);
}

interface Ouverture {
  d: Commande; etape: { id: string; funnel_id: string; prix: PrixEtape[] }; contact: Contact; nouveau: boolean; affilie: string | null;
  actif: { id: IdFournisseur; test: boolean }; prenom: string; nom: string; adresse: Adresse | null; offresSuivantes: boolean;
}

// La vente en attente, ses lignes et sa réservation, en une transaction.
async function ouvrir(o: Ouverture): Promise<{ caisseId: string; saleId: string; tentative: number; calcul: Calcul; accord: string } | { attente: true } | Extract<Issue, { ok: false }>> {
  const { d, etape, contact, actif } = o;
  const code = d.code ? normaliserCode(d.code) : null;
  if (d.code && !code) return { ok: false, erreur: 'This code isn’t valid.', champ: 'code' };
  return tx(async (t: Requete) => {
    // Un seul envoi du même formulaire entre ici ; le second trouve le passage déjà écrit.
    await t(`select pg_advisory_xact_lock(hashtextextended($1, 7))`, [d.cle]);
    const [avant] = await t<{ id: string; sale_id: string; status: string; attempt: number; occupe: boolean }>(
      `select id, sale_id, status, attempt, coalesce(busy_until > now(), false) as occupe from checkouts where form_key = $1 for update`, [d.cle]);
    if (avant && (avant.status !== 'open' || avant.occupe)) return { attente: true as const };

    // Les offres limitées, toujours dans le même ordre, pour que deux achats simultanés ne prennent pas la même place.
    const voulus = etape.prix.filter((p) => p.id === d.prixId || d.bumps.includes(p.id));
    for (const id of [...new Set(voulus.filter((p) => p.sales_limit !== null).map((p) => p.offer_id))].sort()) {
      const [off] = await t<{ name: string; sales_limit: number | null }>(`select name, sales_limit from offers where id = $1 for update`, [id]);
      if (off?.sales_limit != null && (await placesPrises(t, id, avant?.sale_id ?? null)) >= off.sales_limit) {
        return { ok: false as const, erreur: `${off.name} is sold out.`, recharger: true };
      }
    }
    const choix = await calculerChoix(etape.prix, d.prixId, d.bumps, code, t, { verrouiller: true, saufVente: avant?.sale_id ?? null });
    if (!choix) return { ok: false as const, erreur: 'This offer has changed. Check it and try again.', recharger: true };
    if (choix.refusCoupon) return { ok: false as const, erreur: choix.refusCoupon, champ: 'code' };
    const { calcul } = choix;
    if (calcul.total_cents !== d.total) return { ok: false as const, erreur: `The total is now ${montant(calcul.total_cents, calcul.devise)}. Check your order and try again.`, recharger: true };

    const accord = phraseAccord(calcul, { offresSuivantes: o.offresSuivantes, fuseau: fuseau() });
    // « nouveau » : le contact est né de ce bon de commande (confirmation.ts). Il le reste quand le même formulaire repart.
    const acheteur = JSON.stringify({ first_name: o.prenom, last_name: o.nom, ...(o.nouveau ? { nouveau: true } : {}) });
    const livraison = o.adresse ? JSON.stringify(o.adresse) : null;
    const fin = minutes(RESERVATION_MIN).toISOString();
    let saleId = avant?.sale_id, caisseId = avant?.id, tentative = 1;
    if (saleId && caisseId) {
      await t(`update sales set contact_id = $2, currency = $3, provider = $4, test = $5, affiliate_id = $6, coupon_id = $7, shipping = $8::text::jsonb, status = 'pending', reserved_until = $9 where id = $1`,
        [saleId, contact.id, calcul.devise, actif.id, actif.test, o.affilie, choix.couponId, livraison, fin]);
      [{ attempt: tentative }] = await t<{ attempt: number }>(
        `update checkouts set contact_id = $2, provider = $3, test = $4, affiliate_id = $5, coupon_id = $6, attempt = attempt + 1, busy_until = now() + interval '90 seconds',
           agreement = $7, agreed_at = now(), buyer = $8::text::jsonb || case when contact_id = $2 and buyer ? 'nouveau' then '{"nouveau": true}'::jsonb else '{}'::jsonb end, session_ref = null, session_url = null where id = $1 returning attempt`,
        [caisseId, contact.id, actif.id, actif.test, o.affilie, choix.couponId, accord || null, acheteur]);
      await t(`delete from sale_items where sale_id = $1 and status <> 'paid'`, [saleId]);
    } else {
      const [s] = await t<{ id: string }>(
        `insert into sales (contact_id, funnel_id, provider, currency, affiliate_id, coupon_id, status, test, shipping, reserved_until)
         values ($1,$2,$3,$4,$5,$6,'pending',$7,$8::text::jsonb,$9) returning id`,
        [contact.id, etape.funnel_id, actif.id, calcul.devise, o.affilie, choix.couponId, actif.test, livraison, fin]);
      saleId = s.id;
      caisseId = randomUUID();
      await t(
        `insert into checkouts (id, token_hash, form_key, funnel_id, step_id, contact_id, sale_id, provider, test, affiliate_id, coupon_id, attempt, busy_until, agreement, agreed_at, buyer)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1, now() + interval '90 seconds', $12, now(), $13::text::jsonb)`,
        [caisseId, empreinte(jetonDe(caisseId, d.cle)), d.cle, etape.funnel_id, etape.id, contact.id, saleId, actif.id, actif.test, o.affilie, choix.couponId, accord || null, acheteur]);
    }
    for (const [i, l] of calcul.lignes.entries()) {
      await t(`insert into sale_items (sale_id, price_id, offer_id, role, step_id, title, amount_cents, discount_cents, access_active, status, position, plan, grants, reserved_until)
               select $1,$2,$3,$4,$5,$6,$7,$8,false,'pending',$9,$10::text::jsonb, grants, $11 from offers where id = $3`,
        [saleId, l.prix.id, l.prix.offer_id, l.role, etape.id, l.titre, l.brut_cents, l.remise_cents, i, l.suite ? JSON.stringify(l.suite) : null, fin]);
    }
    // Quoi qu'il arrive au navigateur, on relira l'état de ce paiement à la fin de la réservation.
    await planifierDans(t, 'ventes.verifier_caisse', { checkout_id: caisseId, tentative }, minutes(RESERVATION_MIN - 5), `ventes.verifier_caisse:${caisseId}:${tentative}`);
    return { caisseId, saleId, tentative, calcul, accord };
  });
}

export interface Finalisation { etat: 'payee' | 'ouverte' | 'expiree' | 'en_cours' | 'inconnue'; caisseId?: string; saleId?: string; ligneId?: string; /** La page changeait la carte de cet abonnement. */ abonnementId?: string; etapeId?: string | null; url?: string | null }

/**
 * Relit une page de paiement chez son prestataire et applique son état : paiement du bon de commande, d'une offre
 * acceptée ensuite, ou nouvelle carte d'un abonnement.
 * Appelé par le retour du navigateur, le webhook et la tâche de reprise, dans n'importe quel ordre.
 */
export async function finaliserSession(session: string): Promise<Finalisation> {
  if (!/^(cs_[A-Za-z0-9_]{10,200}|wp_[A-Za-z0-9_-]{32})$/.test(session)) return { etat: 'inconnue' };
  const caisse = await one<{ id: string; sale_id: string; step_id: string | null; session_url: string | null }>(`select id, sale_id, step_id, session_url from checkouts where session_ref = $1`, [session]);
  const ligne = caisse ? null : await one<{ id: string; sale_id: string; step_id: string | null; session_url: string | null }>(`select id, sale_id, step_id, session_url from sale_items where session_ref = $1`, [session]);
  const cible = caisse ?? ligne;
  if (!cible) return carteChangee(session);
  const base = { caisseId: caisse?.id, saleId: cible.sale_id, ligneId: ligne?.id, etapeId: cible.step_id, url: cible.session_url };
  const v = (await one<{ currency: string; provider: string }>(`select currency, provider from sales where id = $1`, [cible.sale_id]))!;
  const pages = fournisseurVentes(v.provider).pages;
  if (!pages) return { etat: 'inconnue' };
  const s = await pages.lire(session);
  if (s.etat === 'ouverte' || s.etat === 'en_cours') return { etat: s.etat, ...base };
  if (s.etat === 'expiree') {
    if (caisse) await liberer(caisse.id);
    else await q(`update sale_items set status = 'failed', reserved_until = null, busy_until = null, session_ref = null, session_url = null where id = $1 and status = 'pending' and session_ref = $2`, [ligne!.id, session]);
    return { etat: 'expiree', ...base };
  }
  const p = { reference: s.etat === 'payee' ? s.reference : null, montant_cents: s.etat === 'payee' ? s.montant_cents : 0, client: s.client, moyen: s.moyen };
  if (s.etat === 'payee' && v.currency !== s.devise) throw new Error(`Session ${session}: paid in ${s.devise}, expected ${v.currency}.`);
  if (caisse) await confirmerVente(cible.sale_id, p); else await confirmerLigne(ligne!.id, p);
  return { etat: 'payee', ...base };
}

/** La tâche de fin de réservation : applique un paiement que personne n'a ramené, ou rend la place. Rejouable. */
export async function verifierCaisse(caisseId: string, tentative: number): Promise<void> {
  if (!estUuid(caisseId)) return;
  const c = await one<{ session_ref: string | null; attempt: number; status: string; provider: string }>(`select session_ref, attempt, status, provider from checkouts where id = $1`, [caisseId]);
  if (!c || c.status !== 'open' || c.attempt !== tentative) return;
  if (c.session_ref) {
    let r = await finaliserSession(c.session_ref);
    if (r.etat === 'ouverte') { await fournisseurVentes(c.provider).pages?.fermer(c.session_ref); r = await finaliserSession(c.session_ref); }
    if (r.etat === 'payee' || r.etat === 'expiree') return;
    throw new Error(`Checkout session still ${r.etat}.`);
  }
  await liberer(caisseId);
}
