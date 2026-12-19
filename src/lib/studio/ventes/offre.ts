// L'offre en un clic, après le bon de commande : accepter débite la carte déjà enregistrée et ajoute une ligne à la
// même vente ; refuser le note. La ligne s'écrit avant le débit (une seule par vente, étape et prix) : un double clic,
// un retour arrière ou une page rechargée retombent sur elle et ne débitent jamais deux fois.
import 'server-only';
import { q, one, tx } from '../../db';
import { fuseau } from '../../config';
import { emettre } from '../evenements';
import { montant } from '../argent';
import { calculer, phraseAccord, type Calcul } from './calcul';
import { confirmerLigne, noterRefus, planifierDans } from './confirmation';
import { fournisseurVentes } from './fournisseurs';
import { ErreurVente, type DemandeDebit, type ResultatDebit } from './fournisseurs/types';
import { unClicOuvert, caisseParId, type Caisse } from './jeton';
import { lireEtapeVente, placesPrises, type PrixEtape, type Requete } from './lecture';
import { allerApres } from './parcours';
import { finaliserSession } from './caisse';

const OUVERTURE_MIN = 35, RESERVATION_MIN = 45;
const minutes = (n: number) => new Date(Date.now() + n * 60_000);
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const ENCORE = 'Your payment is still being processed. Wait a moment before trying again.';

export type IssueOffre =
  | { ok: true; url: string }
  /** `carte` : proposer de payer avec une autre carte. `retour` : le un-clic n'est plus possible, revenir au bon de commande. */
  | { ok: false; erreur: string; carte?: boolean; recharger?: boolean };

export const FINI = 'This offer has expired. Go back to the order form to buy it.';

interface LigneOffre { id: string; status: string; attempt: number; occupe: boolean; session_ref: string | null; session_url: string | null; price_id: string }
const LIGNE = `select id, status, attempt, coalesce(busy_until > now(), false) as occupe, session_ref, session_url, price_id::text from sale_items`;

const calculSeul = (p: PrixEtape): Calcul => calculer([{ prix: p, role: 'main' }], null, new Date());

/** L'acheteur accepte l'offre de cette étape. `montantVu` : ce que la page lui a montré à payer aujourd'hui. */
export async function accepterOffre(etapeId: string, caisse: Caisse | null, d: { prixId: string; montantVu: number; autreCarte?: boolean; admin?: boolean }): Promise<IssueOffre> {
  const etape = await lireEtapeVente(etapeId);
  if (!etape || (!etape.ouverte && !d.admin) || (etape.kind !== 'upsell' && etape.kind !== 'downsell')) return { ok: false, erreur: 'This offer is no longer available.' };
  if (!caisse || caisse.funnel_id !== etape.funnel_id) return { ok: false, erreur: FINI };

  // Déjà acceptée : on continue, sans rien débiter.
  const achetee = await one(`select 1 from sale_items where sale_id = $1 and step_id = $2 and status in ('paid','refunded')`, [caisse.sale_id, etape.id]);
  if (achetee) return { ok: true, url: await allerApres(caisse.sale_id, etape.id, 'yes') };
  if (!unClicOuvert(caisse, etape.funnel_id)) return { ok: false, erreur: FINI };

  const prix = etape.prix.find((p) => p.role === 'main' && p.id === d.prixId);
  if (!prix || prix.currency !== caisse.currency) return { ok: false, erreur: 'This offer is no longer available.', recharger: true };
  const calcul = calculSeul(prix);
  if (calcul.total_cents !== d.montantVu) return { ok: false, erreur: `The price is now ${montant(calcul.total_cents, calcul.devise)}. Check it and try again.`, recharger: true };

  const l = await reserver(etape.id, etape.kind, caisse, prix, calcul);
  if ('issue' in l) return l.issue;
  if ('attendre' in l) return attendre(l.attendre, caisse, etape.id);
  const accord = phraseAccord(calcul, { offresSuivantes: false, fuseau: fuseau() });
  const demande: DemandeDebit = {
    venteId: caisse.sale_id, ligneId: l.id, tentative: l.attempt, titre: calcul.lignes[0].titre, devise: calcul.devise, montant_cents: calcul.total_cents,
    client: caisse.customer_ref, moyen: caisse.payment_method_ref, email: caisse.email, retour: etape.chemin, expire: minutes(OUVERTURE_MIN), mention: accord,
  };
  const fournisseur = fournisseurVentes(caisse.provider);
  try {
    if (!calcul.carte) await confirmerLigne(l.id, { reference: null, montant_cents: 0 });
    else {
      const r: ResultatDebit = d.autreCarte ? { etat: 'carte' } : await fournisseur.debiter(demande);
      if (r.etat === 'refuse') {
        await q(`update sale_items set status = 'failed', busy_until = null, reserved_until = null where id = $1 and status = 'pending'`, [l.id]);
        await noterRefus(caisse.sale_id, r.message, { montant: calcul.total_cents, kind: 'upsell' });
        return { ok: false, erreur: r.message, carte: true };
      }
      if (r.etat === 'carte') {
        // La banque veut voir l'acheteur, ou il change de carte : une page de paiement pour cette seule offre.
        const page = await fournisseur.pageDeSecours(demande, r.reference);
        await q(`update sale_items set session_ref = $2, session_url = $3, busy_until = null where id = $1`, [l.id, page.session, page.url]);
        return { ok: true, url: page.url };
      }
      await confirmerLigne(l.id, { reference: calcul.total_cents > 0 ? r.reference : null, montant_cents: calcul.total_cents });
    }
    return { ok: true, url: await allerApres(caisse.sale_id, etape.id, 'yes') };
  } catch (e) {
    if (await one(`select 1 from sale_items where id = $1 and status = 'paid'`, [l.id])) return { ok: true, url: await allerApres(caisse.sale_id, etape.id, 'yes') };
    if (e instanceof ErreurVente) {
      await q(`update sale_items set status = 'failed', busy_until = null, reserved_until = null where id = $1 and status = 'pending'`, [l.id]);
      return { ok: false, erreur: e.message };
    }
    // On ne sait pas si la carte a été débitée : la ligne reste en attente avec le même numéro d'essai. Un nouveau clic
    // rejoue la même demande (même clé chez le prestataire), et la tâche de reprise relit l'état.
    console.error('[ventes]', (e as Error).message);
    await q(`update sale_items set busy_until = null where id = $1`, [l.id]);
    return { ok: false, erreur: 'We couldn’t confirm the payment. Try again: you won’t be charged twice.' };
  }
}

type Reservation = { id: string; attempt: number } | { attendre: string } | { issue: IssueOffre };

async function reserver(etapeId: string, role: 'upsell' | 'downsell', caisse: Caisse, prix: PrixEtape, calcul: Calcul): Promise<Reservation> {
  const r = await tx(async (t: Requete): Promise<Reservation | { session: LigneOffre }> => {
    await t(`select id from sales where id = $1 for update`, [caisse.sale_id]);
    const deja = await t<LigneOffre>(`${LIGNE} where sale_id = $1 and step_id = $2`, [caisse.sale_id, etapeId]);
    const faite = deja.find((x) => x.status === 'paid' || x.status === 'refunded') ?? deja.find((x) => x.status === 'pending' && x.occupe);
    if (faite) return { attendre: faite.id };
    const autre = deja.find((x) => x.status === 'pending' && x.session_ref);
    if (autre) return { session: autre };
    // Un débit resté sans réponse sur un autre prix de la même page : la tâche de reprise doit d'abord le régler.
    if (deja.some((x) => x.status === 'pending' && x.price_id !== prix.id)) return { issue: { ok: false, erreur: ENCORE } };
    if (prix.sales_limit !== null) {
      await t(`select id from offers where id = $1 for update`, [prix.offer_id]);
      const moi = deja.some((x) => x.status === 'pending') ? 1 : 0;
      if ((await placesPrises(t, prix.offer_id)) - moi >= prix.sales_limit) return { issue: { ok: false, erreur: `${prix.offre} is sold out.`, recharger: true } };
    }
    const ligne = calcul.lignes[0];
    const fin = minutes(RESERVATION_MIN).toISOString();
    // Un essai refusé prend un nouveau numéro ; un essai sans réponse garde le sien, pour rejouer la même demande.
    const [l] = await t<{ id: string; attempt: number }>(
      `insert into sale_items (sale_id, price_id, offer_id, role, step_id, title, amount_cents, discount_cents, access_active, status, attempt, busy_until, position, plan, grants, reserved_until)
       select $1,$2,$3,$4,$5,$6,$7,0,false,'pending',1, now() + interval '90 seconds', (select count(*) from sale_items where sale_id = $1), $8::text::jsonb, grants, $9 from offers where id = $3
       on conflict (sale_id, step_id, price_id) do update set attempt = case when sale_items.status = 'failed' then sale_items.attempt + 1 else sale_items.attempt end,
         status = 'pending', busy_until = excluded.busy_until, reserved_until = excluded.reserved_until, session_ref = null, session_url = null,
         title = excluded.title, amount_cents = excluded.amount_cents, plan = excluded.plan, grants = excluded.grants
       returning id, attempt`,
      [caisse.sale_id, prix.id, prix.offer_id, role, etapeId, ligne.titre, ligne.brut_cents, ligne.suite ? JSON.stringify(ligne.suite) : null, fin]);
    await planifierDans(t, 'ventes.verifier_ligne', { item_id: l.id, tentative: l.attempt }, minutes(3), `ventes.verifier_ligne:${l.id}:${l.attempt}`);
    return l;
  });
  if (!('session' in r)) return r;
  // Une page de paiement est restée ouverte pour cette offre (retour arrière) : on la relit avant tout nouvel essai.
  const s = r.session;
  const pages = fournisseurVentes(caisse.provider).pages;
  if (pages) {
    const lue = await pages.lire(s.session_ref!);
    if (lue.etat === 'en_cours') return { issue: { ok: false, erreur: ENCORE } };
    if (lue.etat === 'payee' || lue.etat === 'enregistree') { await finaliserSession(s.session_ref!); return { attendre: s.id }; }
    if (lue.etat === 'ouverte' && s.price_id === prix.id && s.session_url) return { issue: { ok: true, url: s.session_url } };
    if (lue.etat === 'ouverte' && !(await pages.fermer(s.session_ref!))) return { issue: { ok: false, erreur: ENCORE } };
  } else if (s.price_id === prix.id && s.session_url) return { issue: { ok: true, url: s.session_url } };
  await q(`update sale_items set status = 'failed', session_ref = null, session_url = null, reserved_until = null where id = $1 and status = 'pending' and session_ref = $2`, [s.id, s.session_ref]);
  return reserver(etapeId, role, caisse, prix, calcul);
}

// Un autre clic est en train de payer cette offre : on attend son résultat.
async function attendre(ligneId: string, caisse: Caisse, etapeId: string): Promise<IssueOffre> {
  for (let i = 0; i < 60; i++) {
    const l = await one<LigneOffre>(`${LIGNE} where id = $1`, [ligneId]);
    if (!l || l.status === 'failed') return { ok: false, erreur: 'Your card was declined. Try another card, or contact your bank.', carte: true };
    if (l.status === 'paid' || l.status === 'refunded') return { ok: true, url: await allerApres(caisse.sale_id, etapeId, 'yes') };
    if (!l.occupe) return l.session_url ? { ok: true, url: l.session_url } : { ok: false, erreur: 'We couldn’t confirm the payment. Try again: you won’t be charged twice.' };
    await pause(500);
  }
  return { ok: false, erreur: ENCORE };
}

/** L'acheteur refuse l'offre : noté une fois, puis l'étape du « non ». Une offre déjà acceptée le reste. */
export async function refuserOffre(etapeId: string, caisse: Caisse | null): Promise<IssueOffre> {
  const etape = await lireEtapeVente(etapeId);
  if (!etape || (etape.kind !== 'upsell' && etape.kind !== 'downsell')) return { ok: false, erreur: 'This offer is no longer available.' };
  if (!caisse || caisse.funnel_id !== etape.funnel_id || caisse.status !== 'paid') return { ok: false, erreur: FINI };
  const note = await one(`insert into upsell_answers (sale_id, step_id, answer) values ($1,$2,'no') on conflict (sale_id, step_id) do nothing returning step_id`, [caisse.sale_id, etape.id]);
  if (note) await emettre(caisse.contact_id, 'upsell.declined', { sale_id: caisse.sale_id, step_id: etape.id, offer_id: etape.prix[0]?.offer_id ?? null });
  const oui = !note && (await one(`select 1 from sale_items where sale_id = $1 and step_id = $2 and status in ('paid','refunded')`, [caisse.sale_id, etape.id]));
  return { ok: true, url: await allerApres(caisse.sale_id, etape.id, oui ? 'yes' : 'no') };
}

/** La page de carte du mode d'essai (le pendant de la page de secours de Stripe) : paie une ligne en attente. */
export async function payerLigneEssai(ligneId: string, caisse: Caisse | null, carte: 'ok' | 'refus' | 'renouvellement'): Promise<IssueOffre> {
  const l = await one<{ id: string; sale_id: string; step_id: string; du: number; attempt: number; title: string; status: string }>(
    `select id, sale_id, step_id, amount_cents - discount_cents as du, attempt, title, status from sale_items where id = $1 and sale_id = $2`, [ligneId, caisse?.sale_id ?? null]);
  if (!l || !caisse || caisse.provider !== 'test') return { ok: false, erreur: FINI };
  if (l.status === 'pending') {
    const r = await fournisseurVentes('test').payer({
      venteId: l.sale_id, caisseId: l.id, tentative: l.attempt, email: caisse.email, devise: caisse.currency, total_cents: l.du, lignes: [{ titre: l.title, montant_cents: l.du }],
      garderCarte: true, mention: '', expire: minutes(OUVERTURE_MIN), retour: '/', carteEssai: carte,
    });
    if (r.etat !== 'paye') return { ok: false, erreur: r.etat === 'refuse' ? r.message : ENCORE };
    await confirmerLigne(l.id, { reference: r.reference, montant_cents: l.du, client: r.client, moyen: r.moyen });
  } else if (l.status === 'failed') return { ok: false, erreur: FINI };
  return { ok: true, url: await allerApres(l.sale_id, l.step_id, 'yes') };
}

/** La tâche de reprise d'une offre restée en attente : applique le débit s'il a eu lieu, sinon rend la place. Rejouable. */
export async function verifierLigne(ligneId: string, tentative: number): Promise<void> {
  const l = await one<LigneOffre & { sale_id: string; du: number; provider: string; checkout: string; reserve: boolean }>(
    `select i.id, i.status, i.attempt, coalesce(i.busy_until > now(), false) as occupe, i.session_ref, i.session_url, i.price_id::text, i.sale_id, i.amount_cents - i.discount_cents as du,
       s.provider, c.id as checkout, coalesce(i.reserved_until > now(), false) as reserve
     from sale_items i join sales s on s.id = i.sale_id join checkouts c on c.sale_id = s.id where i.id = $1`, [ligneId]);
  if (!l || l.status !== 'pending' || l.attempt !== tentative) return;
  if (l.occupe) throw new Error('Payment still in progress.');
  const { pages, debitDeLaLigne } = fournisseurVentes(l.provider);
  if (pages) {
    if (l.session_ref) {
      let r = await finaliserSession(l.session_ref);
      if (r.etat === 'ouverte' && !l.reserve) { await pages.fermer(l.session_ref); r = await finaliserSession(l.session_ref); }
      if (r.etat === 'payee' || r.etat === 'expiree') return;
      throw new Error(`Checkout session still ${r.etat}.`);
    }
    const client = (await caisseParId(l.checkout))?.customer_ref;
    const debit = client && l.du > 0 ? await debitDeLaLigne?.(client, l.id) : null;
    if (debit) { await confirmerLigne(l.id, { reference: debit.reference, montant_cents: debit.montant_cents }); return; }
  } else if (l.session_ref && l.reserve) throw new Error('Card page still open.');
  await q(`update sale_items set status = 'failed', busy_until = null, reserved_until = null, session_ref = null, session_url = null where id = $1 and status = 'pending' and attempt = $2`, [l.id, tentative]);
}
