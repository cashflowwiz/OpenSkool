// Les éléments d'un compte systeme.io, tels que son API les décrit, vers les nôtres. Des fonctions pures : elles ne lisent
// ni la base ni le réseau, et rendent ce qui sera écrit avec la liste de ce qui n'a pas suivi. Ce qui désigne un autre
// élément garde son identifiant de là-bas ; l'écriture (ecriture.ts) le remplace par le nôtre.
import 'server-only';
import { enLettresSimples } from '../../lettres';
import { normaliserEmail } from '../../securite';
import { telephoneImporte } from '../telephone';
import { lireValeur, type Champ } from '../contacts-outils/champs';
import { lireAdresse } from '../webhooks/adresse';
import { normaliserCode } from '../ventes/lecture';
import { DEVISES } from '../ventes/reglages';
import { adresseSure } from '../tunnels/pages';
import type { But, Genre } from '../tunnels/modeles';
import type { Dons } from '../ventes/acces';
import type { Intervalle } from '../ventes/calcul';
import type { TypeDeclencheur } from '../automatisations/modele';
import { entier, estObj, ident, objets, ouiNon, texte, type Obj } from './api';
import { adresseEntiere, htmlVersMarkdown, texteDe } from './html';
import { Carnet, type Note } from './phrases';

/** Coupe sans laisser une moitié d'émoji. */
export const couper = (s: string, max: number): string => (s.length <= max ? s : s.slice(0, max).replace(/[\ud800-\udbff]$/, ''));
const ligne = (v: unknown, max: number): string => couper((texte(v) ?? '').replace(/\s+/g, ' '), max);
const instant = (v: unknown): string | null => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? new Date(t).toISOString() : null; };

// ── Champs et textes personnels ─────────────────────────────────────────────────────────────────────────────
// Les champs d'office d'un compte systeme.io : ils ne sont créés ici que si un contact les remplit.
export const CHAMPS_OFFICE = new Set(['first_name', 'surname', 'last_name', 'email', 'phone_number', 'country', 'street_address', 'street_number', 'neighborhood', 'city', 'state', 'postcode', 'company_name', 'tax_number']);
/** Ceux que notre fiche a déjà. Un autre, même nommé « phone » ou « firstname », est un champ que la personne a créé. */
export const DE_LA_FICHE = new Set(['first_name', 'surname', 'last_name', 'email', 'phone_number']);
const DE_BASE: Record<string, string> = { first_name: 'first_name', firstname: 'first_name', surname: 'last_name', last_name: 'last_name', lastname: 'last_name', email: 'email', phone_number: 'phone', phone: 'phone' };
export const CLE_TELEPHONE = 'systeme_io_phone';

/** La clé d'un champ, depuis son nom chez eux : « Date d'arrivée » devient date_d_arrivee. */
export function cleDeChamp(slug: string): string {
  const s = enLettresSimples(slug).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const cle = (/^[a-z]/.test(s) ? s : `f_${s}`).slice(0, 40).replace(/_+$/, '');
  return Object.values(DE_BASE).includes(cle) || cle === 'source' ? `${cle.slice(0, 36)}_sio` : cle;
}

/** Nos clés, par identifiant de champ chez systeme.io ; `ici` : le champ qui existait déjà, avec son type. */
export type Champs = Map<string, { cle: string; ici: Champ | null }>;

/** {first_name} et {{First name}} deviennent {{first_name}} ; un champ inconnu reste écrit tel quel. */
export function personnel(t: string, champs: Champs, inconnus?: Set<string>): string {
  return t.replace(/\{\{\s*([a-z][a-z0-9 _-]{0,60}?)\s*\}\}|\{([a-z][a-z0-9_]{1,60})\}/gi, (tout, a?: string, b?: string) => {
    const ecrit = (a ?? b ?? '').trim(), slug = ecrit.toLowerCase().replace(/[\s-]+/g, '_');
    const cle = (champs.get(ecrit) ?? champs.get(slug))?.cle ?? (Object.prototype.hasOwnProperty.call(DE_BASE, slug) ? DE_BASE[slug] : null);
    if (cle) return `{{${cle}}}`;
    inconnus?.add(tout);
    return tout;
  });
}

// ── Contacts ────────────────────────────────────────────────────────────────────────────────────────────────
export type EtatEmail = 'active' | 'unconfirmed' | 'unsubscribed' | 'bounced';
/** Le compte ne dit pas clairement si cette personne veut encore des e-mails. */
const accordFlou = (o: Obj): boolean => { const dit = [o.unsubscribed, o.bounced, o.needsConfirmation].map(ouiNon); return dit.includes(null) && !dit.includes(true); };
/** Dans le doute, une personne ne reçoit rien : elle arrive « pas confirmée ». */
export const etatEmail = (o: Obj): EtatEmail => (ouiNon(o.unsubscribed) ? 'unsubscribed' : ouiNon(o.bounced) ? 'bounced' : ouiNon(o.needsConfirmation) || accordFlou(o) ? 'unconfirmed' : 'active');

export interface ContactLu {
  email: string; first: string | null; last: string | null; phone: string | null; fields: Record<string, unknown>;
  tags: string[]; status: EtatEmail; at: string | null; url: string | null;
}
export function traduireContact(o: Obj, champs: Champs): { data: ContactLu | null; nom: string; notes: Note[] } {
  const carnet = new Carnet();
  const email = normaliserEmail(texte(o.email) ?? '');
  const valeurs = new Map(objets(o.fields).map((f) => [texte(f.slug) ?? '', typeof f.value === 'string' ? f.value.trim() : typeof f.value === 'number' ? String(f.value) : '']).filter(([k, v]) => k && v) as [string, string][]);
  const noms = new Map(objets(o.fields).map((f) => [texte(f.slug) ?? '', ligne(f.fieldName, 80)]));
  if (!email) { carnet.noter('contact_sans_email', texte(o.email) ?? undefined); return { data: null, nom: ligne(o.email, 200), notes: carnet.notes() }; }

  const fields: Record<string, unknown> = {};
  const numero = valeurs.get('phone_number');
  const phone = numero ? telephoneImporte(numero, valeurs.get('country')) : null;
  if (numero && !phone) { fields[CLE_TELEPHONE] = couper(numero, 500); carnet.noter('contact_telephone'); }
  for (const [slug, v] of valeurs) {
    const c = DE_LA_FICHE.has(slug) ? null : champs.get(slug);
    if (!c) continue;
    const lue = c.ici ? lireValeur(c.ici, v) : couper(v, 500);
    if (v.length > 500) carnet.noter('contact_texte', noms.get(slug));
    if (lue === undefined) carnet.noter('contact_valeur', c.ici?.label);
    else if (lue !== null) fields[c.cle] = lue;
  }
  const propre = (v: string | undefined) => (v ? couper(v.replace(/[\r\n<>]/g, ''), 80) || null : null);
  if (accordFlou(o)) carnet.noter('contact_accord');
  const at = instant(o.registeredAt);
  return {
    nom: email, notes: carnet.notes(),
    data: {
      email, phone, fields, first: propre(valeurs.get('first_name')), last: propre(valeurs.get('surname') ?? valeurs.get('last_name')), status: etatEmail(o),
      tags: objets(o.tags).map((t) => ident(t.id)).filter((x): x is string => x !== null), at: at && Date.parse(at) <= Date.now() ? at : null, url: ligne(o.sourceURL, 300) || null,
    },
  };
}

// ── Formations ──────────────────────────────────────────────────────────────────────────────────────────────
export interface CoursLu { title: string; description: string; image: string | null; /** L'adresse donnée aux élèves. */ url: string | null; /** L'étape du tunnel qui la vend. */ vente?: string | null }
export function traduireCours(o: Obj): { data: CoursLu; notes: Note[] } {
  const carnet = new Carnet();
  const description = texteDe(texte(o.description) ?? '');
  if (description.length > 600) carnet.noter('cours_texte');
  if (ouiNon(o.active) === false) carnet.noter('cours_eteint');
  if (ouiNon(o.issueCertificateUponCompletion)) carnet.noter('cours_certificat');
  if (ouiNon(o.emailRemindersEnabled)) carnet.noter('cours_rappel');
  if (!/^en([-_]|$)/i.test(texte(o.locale) ?? 'en')) carnet.noter('cours_langue');
  if (texte(o.embeddedCode)) carnet.noter('cours_code');
  return { data: { title: ligne(o.name, 120) || 'Untitled course', description: couper(description, 600), image: estObj(o.image) ? adresseSure(o.image.url) : null, url: texte(o.coursePublicUrl), vente: ident(o.salesFunnelStepId) }, notes: carnet.notes() };
}
// Ici, n'importe quelle formation ouvre la Communauté : une communauté de là-bas devient une formation sans leçon, et y entrer
// en ouvre l'accès. Son identifiant et ceux de ses membres prennent une lettre, pour ne pas croiser ceux des formations.
export const idCommunaute = (id: string): string => `c${id}`;
export const idMembre = (id: string): string => `m${id}`;
export const estCommunaute = (id: string): boolean => id.startsWith('c');
export function traduireCommunaute(o: Obj): CoursLu {
  return { title: ligne(o.name, 120) || 'Community', description: '', image: adresseSure(o.imagePath), url: texte(o.communityPublicUrl) };
}
export interface ModuleLu { id: string; title: string; position: number; lecons: { id: string; title: string; position: number; delai: boolean; eteinte: boolean }[] }
export function traduireModules(v: unknown): ModuleLu[] {
  const rang = (a: { position: number }, b: { position: number }) => a.position - b.position;
  return objets(v).flatMap((m, i) => {
    const id = ident(m.id);
    if (!id) return [];
    const lecons = objets(m.lectures).flatMap((l, j) => { const lid = ident(l.id); return lid ? [{ id: lid, title: ligne(l.name, 160) || 'Untitled lesson', position: entier(l.position) ?? j, delai: (entier(l.delayBeforePreviousLecture) ?? 0) > 0, eteinte: ouiNon(l.active) === false }] : []; });
    return [{ id, title: ligne(m.name, 120) || 'Untitled module', position: entier(m.position) ?? i, lecons: lecons.sort(rang) }];
  }).sort(rang);
}

/** Ce qu'ouvre un accès à une formation. Seul « full » ouvre tout : une liste de modules ou un mot inconnu vaut une partie. `muet` :
 *  ce que vaut un accès dont le compte ne dit rien. */
type Ouverture = 'tout' | 'peu_a_peu' | 'partie';
function ouverture(type: unknown, modules: unknown, muet: Ouverture = 'partie'): Ouverture {
  const t = texte(type);
  if (Array.isArray(modules) && modules.length) return 'partie';
  return t === null ? muet : /^full/i.test(t) ? 'tout' : /^dripping/i.test(t) ? 'peu_a_peu' : 'partie';
}

export interface AccesLu { contact: string; email: string; status: EtatEmail; cours: string }
/** L'inscription d'une personne à une formation ; null : illisible. */
export function traduireAcces(o: Obj): { data: AccesLu | null; nom: string; ouvrir: boolean; notes: Note[] } | null {
  const c = estObj(o.contact) ? o.contact : null, f = estObj(o.course) ? o.course : null;
  const email = normaliserEmail(texte(c?.email) ?? ''), contact = ident(c?.id), cours = ident(f?.id);
  if (!c || !email || !contact || !cours) return null;
  // Rien ne s'ouvre sans un oui clair, ni quand le compte ne dit pas ce que la personne avait.
  const carnet = new Carnet(), quoi = ouverture(o.accessType, null), ouvert = ouiNon(o.active) === true;
  if (!ouvert) carnet.noter('acces_ferme', email);
  else if (quoi === 'partie') carnet.noter('acces_partiel', email);
  else if (quoi === 'peu_a_peu') carnet.noter('acces_progressif');
  return { data: { contact, email, status: etatEmail(c), cours }, nom: email, ouvrir: ouvert && quoi !== 'partie', notes: carnet.notes() };
}

// ── Produits et prix ────────────────────────────────────────────────────────────────────────────────────────
export interface PrixLu {
  label: string; type: 'one_time' | 'subscription' | 'payment_plan'; amount_cents: number; currency: string; interval: Intervalle | null; interval_count: number;
  installments: number | null; trial_days: number;
  /** Une version épuisée là-bas, quand d'autres se vendent encore. */
  epuise?: true;
}
const JOURS: Record<Intervalle, number> = { day: 1, week: 7, month: 30, year: 365 };
const ECART_MAX: Record<Intervalle, number> = { day: 365, week: 52, month: 12, year: 1 };
const estIntervalle = (v: unknown): v is Intervalle => typeof v === 'string' && Object.prototype.hasOwnProperty.call(JOURS, v);

export function traduirePrix(p: Obj, label?: string): { data: PrixLu | null; nom: string; notes: Note[] } {
  const carnet = new Carnet();
  const nom = label ?? (ligne(p.name, 80) || ligne(p.innerName, 80));
  const montant = entier(p.amount), currency = (texte(p.currency) ?? '').toUpperCase();
  const rien = (): { data: null; nom: string; notes: Note[] } => ({ data: null, nom, notes: carnet.notes() });
  const dire = montant === null ? nom : `${nom ? `${nom}, ` : ''}${(montant / 100).toFixed(2)} ${currency}`;
  if (!DEVISES.includes(currency)) { carnet.noter('prix_devise', dire); return rien(); }
  const r = estObj(p.recurringOptions) ? p.recurringOptions : null;
  const fois = p.type === 'limited_subscription' ? entier(r?.limitOfPayments) : null;
  // Une façon de payer inconnue n'est pas un paiement en une fois. Un abonnement limité à un seul paiement en est un.
  if (p.type !== 'one_shot' && p.type !== 'subscription' && p.type !== 'limited_subscription') { carnet.noter('prix_rythme', dire); return rien(); }
  const type = p.type === 'subscription' ? 'subscription' : p.type === 'limited_subscription' && fois !== 1 ? 'payment_plan' : 'one_time';
  if (montant === null || montant > 99_999_999 || (montant < 50 && (montant !== 0 || type !== 'one_time'))) { carnet.noter('prix_montant', dire); return rien(); }
  if (p.taxBehavior === 'exclusive' && montant > 0) carnet.noter('prix_taxe', dire);
  const base = { label: nom, type, amount_cents: montant, currency } as const;
  if (type === 'one_time') return { nom, notes: carnet.notes(), data: { ...base, interval: null, interval_count: 1, installments: null, trial_days: 0 } };
  let interval = estIntervalle(r?.interval) ? r.interval : null, n = entier(r?.intervalCount) ?? 0;
  // Douze mois et « tous les ans » sont la même chose ; vingt-quatre mois n'existent pas ici.
  if (interval === 'month' && n % 12 === 0 && n > 0) { interval = 'year'; n /= 12; }
  // Sans essai gratuit, sa durée est vide ou nulle. Une durée illisible ferait payer tout de suite qui avait un essai.
  const gratuit = r?.trialPeriod == null ? 0 : entier(r.trialPeriod) ?? NaN, unite = estIntervalle(r?.trialInterval) ? JOURS[r.trialInterval] : null;
  if (!interval || n < 1 || n > ECART_MAX[interval] || (type === 'payment_plan' && !(fois !== null && fois >= 2 && fois <= 60)) || Number.isNaN(gratuit) || (gratuit > 0 && !unite)) { carnet.noter('prix_rythme', dire); return rien(); }
  const essai = Math.max(0, gratuit) * (unite ?? 0);
  if (essai > 730) carnet.noter('prix_essai', dire);
  return { nom, notes: carnet.notes(), data: { ...base, interval, interval_count: n, installments: type === 'payment_plan' ? fois : null, trial_days: Math.min(730, essai) } };
}

export interface ProduitLu {
  name: string; description: string; kind: 'digital' | 'physical'; cours: string[]; tags: string[]; files: NonNullable<Dons['files']>;
  /** Ce qui reste à vendre ; null : sans limite. */
  stock: number | null;
  /** Le numéro de son image dans les fichiers du compte, puis l'adresse trouvée (lecture.ts). */
  photo: string | null; image: string | null;
}
/** `plan` : la formule chez systeme.io. Une version d'un produit physique a son propre identifiant, et partage parfois sa formule. */
export interface PrixDeProduit { id: string; plan: string | null; nom: string; data: PrixLu | null; notes: Note[] }

/** Un produit numérique : ce qu'il ouvre, et ses prix. `fichiers` : l'adresse des fichiers du compte, par identifiant. */
export function traduireNumerique(o: Obj, id: string, fichiers: Map<string, { name: string; url: string }>): { data: ProduitLu; prix: PrixDeProduit[]; notes: Note[] } {
  const carnet = new Carnet();
  const cours = new Set<string>(), tags = new Set<string>(), files = new Map<string, { name: string; url: string }>();
  for (const r of objets(o.resources)) {
    const course = ident(r.courseId);
    if ((entier(r.expirationPeriod) ?? 0) > 0 || texte(r.accessFrom)) carnet.noter('produit_fin');
    switch (r.type) {
      case 'membership_course': {
        const quoi = ouverture(r.enrollmentAccessType, r.modules, 'tout');
        if (quoi === 'partie') carnet.noter('produit_partiel');
        else if (course) { cours.add(course); if (quoi === 'peu_a_peu') carnet.noter('produit_progressif'); } else carnet.noter('produit_cours');
        break;
      }
      case 'membership_course_bundle': carnet.noter('produit_pack'); break;
      case 'systemeio_tag': { const t = ident(texte(r.value) ?? r.value); if (t) tags.add(t); else carnet.noter('produit_tag'); break; }
      case 'community_access': { const c = ident(texte(r.value) ?? r.value); if (c) cours.add(idCommunaute(c)); else carnet.noter('produit_communaute'); break; }
      case 'booking_event': carnet.noter('produit_rendezvous'); break;
      case 'downloadable_file': {
        const f = fichiers.get(ident(r.dataFileId) ?? '');
        if (f) { files.set(f.url, f); carnet.noter('produit_fichier', f.name); } else carnet.noter('produit_fichier_absent');
        break;
      }
      default: carnet.noter('produit_autre');
    }
  }
  const prix = objets(o.pricePlans).flatMap((p) => { const pid = ident(p.id); return pid ? [{ id: `${id}-${pid}`, plan: pid, ...traduirePrix(p) }] : []; });
  if (!prix.length) carnet.noter('produit_sans_prix');
  if (ident(o.confirmationEmailId)) carnet.noter('produit_mail');
  return { data: { name: ligne(o.name, 120) || 'Untitled product', description: '', kind: 'digital', cours: [...cours], tags: [...tags], files: [...files.values()].slice(0, 50), stock: null, photo: null, image: null }, prix, notes: carnet.notes() };
}

/** Un produit physique : un prix par version (taille, couleur…). */
export function traduirePhysique(o: Obj, id: string): { data: ProduitLu; prix: PrixDeProduit[]; notes: Note[] } {
  const carnet = new Carnet();
  carnet.noter('produit_port');
  // Un prix sans formule : le montant du produit, payé en une fois.
  const simple = (montant: unknown): Obj => ({ type: 'one_shot', amount: montant, currency: o.currency, name: '' });
  const base = estObj(o.pricePlan) ? o.pricePlan : simple(o.price);
  const versions = objets(o.productVariants);
  const photos = [...new Set([...(Array.isArray(o.images) ? o.images : []), ...versions.map((v) => v.imageId)].map(ident).filter((v): v is string => v !== null))];
  if (photos.length > 1) carnet.noter('produit_images');
  // Le stock, ce qui reste à vendre. Ici, la limite vaut pour toute l'offre : ce qui reste de chaque version s'additionne.
  // Un compte qui ne dit pas ce qui reste, ou s'il y a une limite, ne fait pas vendre sans limite.
  const restes = versions.map((v) => entier(v.stock)).filter((n): n is number => n !== null);
  const limite = ouiNon(o.limitStock) ?? (restes.length > 0 || entier(o.stock) !== null);
  const reste = limite ? (restes.length ? restes.reduce((a, b) => a + Math.max(0, b), 0) : entier(o.stock) ?? 0) : null;
  const stock = reste === null ? null : Math.min(Math.max(0, reste), 999_999_999);
  if (stock === 0) carnet.noter('produit_epuise'); else if (stock !== null && versions.length > 1) carnet.noter('produit_versions');
  const prix = versions.length ? versions.flatMap((v) => {
    const vid = ident(v.id);
    const nom = couper(objets(v.productOptionValues).map((x) => ligne(x.value, 40)).filter(Boolean).join(' / ') || ligne(v.sku, 80), 80);
    const plan = estObj(v.pricePlan) ? v.pricePlan : entier(v.price) !== null ? { ...base, amount: v.price } : base;
    if (!vid) return [];
    const p = { id: `${id}-${vid}`, plan: ident(plan.id), ...traduirePrix(plan, nom) };
    return [p.data && stock && entier(v.stock) === 0 ? { ...p, data: { ...p.data, epuise: true as const }, notes: [...p.notes, { c: 'version_epuisee' as const }] } : p];
  }) : [{ id: `${id}-${ident(base.id) ?? 'prix'}`, plan: ident(base.id), ...traduirePrix(base, '') }];
  const description = texteDe(texte(o.description) ?? '');
  if (description.length > 5000) carnet.noter('produit_texte');
  return { data: { name: ligne(o.name, 120) || 'Untitled product', description: couper(description, 5000), kind: 'physical', cours: [], tags: [], files: [], stock, photo: photos[0] ?? null, image: null }, prix, notes: carnet.notes() };
}

export interface CodeLu { code: string; name: string; kind: 'percent' | 'fixed'; value: number; currency: string | null; max: number | null; expires: string | null; actif: boolean }
export function traduireCode(o: Obj): { data: CodeLu | null; nom: string; notes: Note[] } {
  const carnet = new Carnet();
  const nom = ligne(o.code, 80) || ligne(o.innerName, 80), code = normaliserCode(o.code);
  const rien = () => ({ data: null, nom, notes: carnet.notes() });
  if (!code) { carnet.noter('code_forme', nom); return rien(); }
  if (o.discountType !== 'fixed' && o.discountType !== 'percent') { carnet.noter('code_valeur', nom); return rien(); }
  const fixe = o.discountType === 'fixed', currency = fixe ? (texte(o.currency) ?? '').toUpperCase() : null;
  const brut = typeof o.discountAmount === 'number' ? o.discountAmount : Number(o.discountAmount);
  const value = fixe ? Math.round(brut) : Math.round(brut * 100) / 100;
  if (!(value > 0) || (fixe ? value > 99_999_999 || !DEVISES.includes(currency!) : value > 100)) { carnet.noter('code_valeur', nom); return rien(); }
  const max = entier(o.limitOfUse), fin = /(?:z|[+-]\d{2}:?\d{2})$/i.test(texte(o.expirationDate) ?? '') ? instant(o.expirationDate) : null;
  // Une fin ou une limite qu'on ne sait pas lire : le code attend un regard, éteint.
  const clair = (fin !== null || o.expirationDate == null) && (max === null ? o.limitOfUse == null : max > 0), actif = ouiNon(o.active) === true;
  if (actif && !clair) carnet.noter('code_limite', nom);
  return { nom: code, notes: carnet.notes(), data: { code, name: ligne(o.innerName, 120), kind: fixe ? 'fixed' : 'percent', value, currency, max: max && max > 0 ? Math.min(max, 2_000_000_000) : null, expires: fin, actif: actif && clair } };
}

// ── Tunnels ─────────────────────────────────────────────────────────────────────────────────────────────────
const GENRES: Record<string, Genre> = {
  squeeze: 'optin', inline: 'optin', popup: 'optin', webinar_registration: 'optin', contact_us_page: 'optin', sales_page: 'sales', 'offer-form': 'checkout', upsell: 'upsell', downsell: 'downsell',
  opt_in_thank_you_page: 'thankyou', order_thank_you_page: 'thankyou', webinar_thank_you: 'thankyou',
};
export const genreEtape = (type: unknown): Genre => (typeof type === 'string' && Object.prototype.hasOwnProperty.call(GENRES, type) ? GENRES[type] : 'page');
export function butDuTunnel(types: string[]): But {
  if (types.some((t) => t === 'offer-form' || t === 'upsell' || t === 'downsell')) return 'sell';
  if (types.some((t) => t.startsWith('webinar'))) return 'webinar';
  return types.some((t) => t === 'squeeze') ? 'audience' : 'custom';
}
// Les moyens de paiement d'une page de commande, par leur début. La carte et ses raccourcis (Apple Pay, Google Pay) existent ici.
const MOYENS: [string, string | null][] = [
  ['stripe:card', null], ['stripe:applepay', null], ['stripe:googlepay', null], ['sandbox', null], ['stripe:ideal', 'iDEAL'], ['stripe:bancontact', 'Bancontact'], ['stripe:klarna', 'Klarna'],
  ['stripe:multibanco', 'Multibanco'], ['stripe:mbway', 'MB WAY'], ['paypal', 'PayPal'], ['mollie', 'Mollie'], ['gocardless', 'GoCardless'], ['mercadopago', 'Mercado Pago'], ['razorpay', 'Razorpay'],
  ['flutterwave', 'Flutterwave'], ['xendit', 'Xendit'], ['paystack', 'Paystack'], ['dlocal', 'dLocal'], ['square', 'Square'], ['secure-and-pay', 'Secure and Pay'], ['cash-on-delivery', 'Cash on delivery'],
];
/** Ceux qui n'existent pas ici, en clair. Un nouveau venu se montre sous le nom que lui donne systeme.io. */
export function moyensPerdus(v: unknown): string[] {
  const noms = (Array.isArray(v) ? v : []).flatMap((m) => { const t = texte(m); if (!t) return []; const connu = MOYENS.find(([debut]) => t.startsWith(debut)); return connu ? connu[1] ?? [] : [t]; });
  return [...new Set(noms)];
}
export interface PrixConnu { id: string; plan: string | null; devise: string; epuise?: boolean }
// Une version épuisée ne prend la place d'aucune autre.
const parStock = (l: PrixConnu[]): PrixConnu[] => [...l.filter((p) => !p.epuise), ...l.filter((p) => p.epuise)];
/** Un produit proposé en plus sur un bon de commande : le prix que sa page lui donnait, et les mots qu'elle avait pour lui. */
export interface OptionVendue { produit: string; prix: string | null; titre?: string; texte?: string }
/** Ce que vend une étape : les prix que montrait sa page, sinon ceux du produit ; et ses produits ajoutés en option. */
export function ceQueVend(genre: Genre, d: { produit: string | null; prix: string[]; options: OptionVendue[] }, prixDe: (produit: string) => PrixConnu[], nomDe: (produit: string) => string, carnet: Carnet): { main: string[]; bumps: { price_id: string; headline: string; description: string }[] } | null {
  // Les prix d'un produit que la page montrait. L'un d'eux n'est pas ici : aucun autre ne prend sa place. Elle ne dit rien :
  // un produit physique montre toutes ses versions, les prix d'un produit numérique demandent un regard.
  let devine = false;
  const montres = (produit: string, vus: string[]): PrixConnu[] => {
    const tous = prixDe(produit), trouves = tous.filter((p) => p.plan !== null && vus.includes(p.plan)), numerique = produit.startsWith('d');
    if (trouves.length || (numerique && vus.length)) return trouves;
    devine ||= numerique && tous.length > 1;
    return tous;
  };
  const aVendre = d.produit ? montres(d.produit, d.prix) : [], places = parStock(aVendre).slice(0, genre === 'checkout' ? 10 : 1), retenus = aVendre.filter((p) => places.includes(p));
  if (!retenus.length) { carnet.noter('commande_prix'); return null; }
  let trop = retenus.length < aVendre.length;
  const devise = retenus[0].devise, main = retenus.filter((p) => p.devise === devise).map((p) => p.id);
  if (main.length < retenus.length) carnet.noter('commande_devises');
  const bumps: { price_id: string; headline: string; description: string }[] = [];
  for (const o of genre === 'checkout' ? d.options : []) {
    const choix = montres(o.produit, o.prix ? [o.prix] : []), p = parStock(choix).at(0), nom = nomDe(o.produit);
    trop ||= choix.length > 1;
    if (!p || p.devise !== devise || main.includes(p.id) || bumps.some((b) => b.price_id === p.id)) carnet.noter('ajout_perdu', nom || undefined);
    else bumps.push({ price_id: p.id, headline: o.titre || couper(nom, 120), description: o.texte ?? '' });
  }
  if (devine) carnet.noter('commande_devinee'); else if (trop) carnet.noter('commande_trop');
  return { main, bumps };
}
/** Une adresse ramenée à ce qui la distingue : le nom du site et son chemin. */
export function adresseNue(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v.trim());
    return /^https?:$/.test(u.protocol) ? `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}` : null;
  } catch { return null; }
}

// ── E-mails ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface MailLu { subject: string; preview: string; body_md: string }
export function traduireMail(contenu: unknown, champs: Champs): { data: MailLu; pret: boolean; notes: Note[] } {
  const c = estObj(contenu) ? contenu : {};
  const carnet = new Carnet(), inconnus = new Set<string>();
  const p = (t: string) => personnel(t, champs, inconnus);
  const subject = couper(p(ligne(c.subject, 300)), 200);
  // Une adresse peut porter un champ personnel (« ?email={email} »), ou n'être que lui. Celle que leur serveur remplit au
  // départ (désinscription, version en ligne) ne mène nulle part ici ; une autre qui se perd est notée, et l'e-mail attend.
  let perdu = false;
  const lien = (brut: string): string | null => {
    const u = adresseEntiere(p(brut));
    if (/^(mailto|tel):/i.test(u) || /^\{\{\w+\}\}$/.test(u)) return u;
    const la = adresseSure(u)?.replace(/%7B%7B(\w+)%7D%7D/gi, '{{$1}}') ?? null;
    if (!la && !/^#?$|^%[A-Z0-9_]+%$|unsubscribe/i.test(u)) { perdu = true; carnet.noter('mail_lien', u.startsWith('data:') ? undefined : u); }
    return la;
  };
  const entier = htmlVersMarkdown(texte(c.bodyHtml) ?? '', { lien, image: lien, champs: p, boutons: true }), body_md = couper(entier, 50_000);
  if (body_md.length < entier.length) carnet.noter('mail_coupe', subject || undefined);
  if (!subject) carnet.noter('mail_objet');
  if (!body_md) carnet.noter('mail_vide', subject || undefined);
  else if (c.editorType === 'visual') carnet.noter('mail_visuel', subject || undefined);
  for (const i of inconnus) carnet.noter('mail_champ', i);
  return { data: { subject, preview: couper(p(ligne(c.previewText, 300)), 200), body_md }, pret: Boolean(subject && body_md && !inconnus.size && !perdu), notes: carnet.notes() };
}

export interface RythmeLu { delay_minutes: number; send_time: string | null; days: number[] }
const SEMAINE = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MINUTES: Record<string, number> = { minute: 1, hour: 60, day: 1440 };
/** Quand part un e-mail d'une campagne. Vide veut dire tout de suite, à toute heure ou tous les jours. `clair` : faux quand une
 *  valeur est là sans qu'on sache la lire ; partir tout de suite serait alors une supposition. */
export function traduireRythme(v: unknown): { rythme: RythmeLu; clair: boolean } {
  const a = estObj(v) ? v : {}, d = estObj(a.delay) ? a.delay : {};
  const valeur = entier(d.value), unite = typeof d.unit === 'string' && Object.prototype.hasOwnProperty.call(MINUTES, d.unit) ? MINUTES[d.unit] : null;
  const heure = texte(a.sendAtLocalTime), lue = /^([01]\d|2[0-3]):[0-5]\d(?=$|:)/.exec(heure ?? '')?.[0] ?? null;
  const sautes = Array.isArray(a.skipWeekdays) ? a.skipWeekdays : [], days = SEMAINE.flatMap((j, i) => (sautes.includes(j) ? [] : [i]));
  const clair = v == null || (estObj(v) && (a.delay == null || (valeur !== null && valeur >= 0 && unite !== null)) && (lue !== null || a.sendAtLocalTime == null)
    && Array.isArray(a.skipWeekdays) && sautes.every((j) => SEMAINE.includes(j)));
  return { clair, rythme: { delay_minutes: Math.min(366 * 1440, Math.max(0, valeur ?? 0) * (unite ?? 0)), send_time: lue, days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] } };
}

// ── Règles d'automatisation ─────────────────────────────────────────────────────────────────────────────────
/** Ce qu'une règle désigne, par son identifiant là-bas ; « vente » : le produit que vend cette étape. */
export type Cible = { quoi: 'tag' | 'course' | 'lesson' | 'step' | 'campaign' | 'vente'; id: string };
export interface DeclencheurLu { type: TypeDeclencheur; cle?: 'tag_id' | 'course_id' | 'lesson_id' | 'step_id' | 'sequence_id' | 'offer_id'; cible?: Cible; /** Le cours d'une leçon. */ cours?: string }
export type ActionLue =
  | { type: 'add_tag' | 'remove_tag' | 'enroll_sequence' | 'leave_sequence' | 'give_course'; cible: Cible }
  | { type: 'send_email'; subject: string; preview: string; body_md: string }
  | { type: 'send_sms'; body: string }
  | { type: 'notify_team'; to: string; subject: string; body: string }
  | { type: 'call_url'; url: string };
export interface RegleLue { declencheurs: DeclencheurLu[]; actions: ActionLue[] }

const NOMS_DECLENCHEUR: Record<string, string> = { booking_created: 'New booking', course_completed: 'Course completed', module_completed: 'Module completed', checkbox: 'Box ticked in a form' };
const NOMS_ACTION: Record<string, string> = { revoke_access_to_course: 'Remove access to a course', enroll_in_course: 'Give part of a course', send_webhook: 'Call a URL', send_sms: 'Send an SMS', send_email: 'Send an email' };

/** « assign_to_pipeline_stage » se lit « Assign to pipeline stage ». */
const enMots = (v: unknown): string => ligne(v, 60).replace(/_/g, ' ').replace(/^[a-z]/, (c) => c.toUpperCase());
const communaute = (v: unknown): string | null => { const id = ident(v); return id && idCommunaute(id); };
const choisi = (v: unknown): boolean => v != null && v !== '' && !(Array.isArray(v) && !v.length);
export function traduireDeclencheurs(v: unknown, carnet: Carnet): DeclencheurLu[] {
  return objets(v).flatMap((t): DeclencheurLu[] => {
    const d = estObj(t.details) ? t.details : {};
    const vers = (type: TypeDeclencheur, cle: DeclencheurLu['cle'], quoi: Cible['quoi'], brut: unknown): DeclencheurLu[] => { const id = ident(brut); if (!id) { carnet.noter('regle_cible'); return []; } return [{ type, cle, cible: { quoi, id } }]; };
    switch (t.type) {
      case 'tag_added': return vers('tag.added', 'tag_id', 'tag', d.tagId);
      case 'tag_removed': return vers('tag.removed', 'tag_id', 'tag', d.tagId);
      case 'form_subscribed':
        // Une case cochée vaut souvent un accord : sans elle, la règle viserait tous les inscrits de la page.
        if (choisi(d.checkboxId)) { carnet.noter('regle_declencheur', NOMS_DECLENCHEUR.checkbox); return []; }
        if (choisi(d.buttonId) || choisi(d.formIds)) carnet.noter('regle_bouton');
        return vers('form.submitted', 'step_id', 'step', d.funnelStepId);
      case 'page_visited': return vers('page.visited', 'step_id', 'step', d.funnelStepId);
      case 'campaign_completed': return vers('sequence.completed', 'sequence_id', 'campaign', d.campaignId);
      case 'enrolled_in_course': return vers('course.access_granted', 'course_id', 'course', d.courseId);
      case 'enrolled_in_community': return vers('course.access_granted', 'course_id', 'course', communaute(d.communityId));
      case 'lecture_completed': {
        const lecon = ident(d.lectureId), cours = ident(d.courseId);
        if (lecon && cours) return [{ type: 'lesson.completed', cle: 'lesson_id', cible: { quoi: 'lesson', id: lecon }, cours }];
        if (ident(d.moduleId)) { carnet.noter('regle_declencheur', NOMS_DECLENCHEUR.module_completed); return []; }
        return vers('lesson.completed', 'course_id', 'course', d.courseId);
      }
      case 'new_sale': return vers('offer.purchased', 'offer_id', 'vente', d.funnelStepId);
      case 'sale_canceled': return [...vers('charge.refunded', 'offer_id', 'vente', d.funnelStepId), ...vers('subscription.canceled', 'offer_id', 'vente', d.funnelStepId)];
      case 'subscription_payment_failed': return vers('subscription.past_due', 'offer_id', 'vente', d.funnelStepId);
      default: carnet.noter('regle_declencheur', NOMS_DECLENCHEUR[String(t.type)] ?? enMots(t.type)); return [];
    }
  });
}

/** Une action ; `message` : l'e-mail ou le SMS qu'elle envoie, déjà lu. */
export function traduireAction(a: Obj, message: Obj | null, champs: Champs, carnet: Carnet): ActionLue | null {
  const d = estObj(a.details) ? a.details : {};
  const vers = (type: 'add_tag' | 'remove_tag' | 'enroll_sequence' | 'leave_sequence' | 'give_course', quoi: Cible['quoi'], brut: unknown): ActionLue | null => { const id = ident(brut); if (!id) { carnet.noter('regle_cible'); return null; } return { type, cible: { quoi, id } }; };
  const perdue = (): null => { carnet.noter('regle_action', NOMS_ACTION[String(a.type)] ?? enMots(a.type)); return null; };
  switch (a.type) {
    case 'add_tag': return vers('add_tag', 'tag', d.tagId);
    case 'remove_tag': return vers('remove_tag', 'tag', d.tagId);
    case 'subscribe_to_campaign': return vers('enroll_sequence', 'campaign', d.campaignId);
    case 'unsubscribe_from_campaign': return vers('leave_sequence', 'campaign', d.campaignId);
    case 'enroll_in_course': {
      const quoi = ouverture(d.courseAccessType, d.courseModuleIds);
      if (quoi === 'partie') return perdue();
      if (quoi === 'peu_a_peu') carnet.noter('regle_progressif');
      return vers('give_course', 'course', d.courseId);
    }
    case 'send_email': {
      if (!message) return perdue();
      const m = traduireMail(message.content, champs);
      carnet.ajouter(m.notes);
      return { type: 'send_email', ...m.data };
    }
    case 'send_email_to_specific_address': {
      const to = normaliserEmail(texte(message?.recipientAddress) ?? '');
      if (!message || !to) return perdue();
      const m = traduireMail(message.content, champs);
      // Un mot à l'équipe part en texte simple : pas de mise en forme.
      return { type: 'notify_team', to, subject: m.data.subject, body: couper(personnel(texteLignes(texte((message.content as Obj | undefined)?.bodyHtml) ?? ''), champs), 5000) };
    }
    case 'send_sms': {
      const body = texte(message?.content);
      if (!body) return perdue();
      carnet.noter('regle_sms');
      return { type: 'send_sms', body: couper(personnel(body, champs), 1600) };
    }
    case 'send_webhook': { const u = lireAdresse(d.webhookUrl); return 'url' in u ? { type: 'call_url', url: u.url } : perdue(); }
    // Une communauté est ici une formation sans leçon. Leur documentation tait cette action ; leur tableau de bord la nomme ainsi.
    case 'grant_access_to_community': return vers('give_course', 'course', communaute(d.communityId));
    default: return perdue();
  }
}
const texteLignes = (html: string): string => html.split(/<br\s*\/?>|<\/(?:p|div|h[1-6]|li|tr)\s*>/i).map(texteDe).filter(Boolean).join('\n');

/** Le message que cherche une action, et où le lire ; null : l'action n'en a pas. */
export function messageDe(a: Obj): string | null {
  const d = estObj(a.details) ? a.details : {};
  const id = ident(a.type === 'send_email' ? d.automationEmailId : a.type === 'send_email_to_specific_address' ? d.automationEmailToSpecificAddressId : a.type === 'send_sms' ? d.smsTemplateId : null);
  return !id ? null : a.type === 'send_email' ? `/mailing/automation-emails/${id}` : a.type === 'send_sms' ? `/sms/templates/${id}` : `/mailing/automation-emails-to-specific-address/${id}`;
}
