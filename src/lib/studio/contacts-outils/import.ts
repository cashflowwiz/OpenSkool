// L'import d'un fichier de contacts : la première ligne nomme les colonnes, reconnues quel que soit leur nom courant.
// Un contact déjà connu est complété, jamais écrasé par du vide, et un désinscrit le reste.
import 'server-only';
import { normaliserEmail } from '../../securite';
import { enregistrerContact, ajouterTag, changerStatutEmail, tagParNom } from '../contacts';
import { telephoneImporte } from '../telephone';
import { champsPersonnalises } from './champs';
import { lireCsv } from './csv';

const COLONNES: Record<string, string[]> = {
  email: ['email', 'e-mail', 'email address', 'mail', 'adresse e-mail', 'adresse email', 'correo'],
  phone: ['phone', 'phone number', 'mobile', 'telephone', 'tel', 'téléphone', 'cell'],
  first_name: ['first name', 'firstname', 'first', 'prenom', 'prénom', 'given name'],
  last_name: ['last name', 'lastname', 'last', 'surname', 'nom', 'nom de famille', 'family name'],
  name: ['name', 'full name', 'nom complet'],
  tags: ['tags', 'tag', 'étiquettes'],
};
// Chaque outil a ses colonnes et ses mots pour dire qu'on n'écrit plus à quelqu'un : « Subscription status : Not subscribed »,
// « Unsubscribed from marketing : true », « UNSUB_TIME : 2025-03-04 », « Accepts marketing : no ». Une seule qui le dit suffit ;
// celles qui parlent des SMS ne disent rien des e-mails.
type Accord = 'statut' | 'refus' | 'accord';
const accordDe = (entete: string): Accord | null => /\b(link|url|token)$/.test(entete) || (/\b(sms|texts?|phone|whatsapp)\b/.test(entete) && !/\be-?mails?\b/.test(entete)) ? null : /\bunsub|opt(ed)?[ -]?out|do not (e-?mail|contact)|d[ée]s(inscri|abonn)/.test(entete) ? 'refus'
  : /^subscribed\b|accepts .*marketing|opt(ed)?[ -]?in\b|marketing consent/.test(entete) ? 'accord'
    : /^((e-?mail|subscription|subscriber|marketing|e-?mail marketing|e-?mail subscription) )?(status|statut)$/.test(entete) ? 'statut' : null;
const PARTI = /\bun-?sub|\b(not|never|non)[\s_-]*(subscribed|abonn|inscrit)|opted?[\s_-]*out|bounce|complain|spam|junk|cleaned|suppressed|(black|block)[\s_-]*list|declined|d[ée]s(inscri|abonn)/;
const EN_ATTENTE = /un-?confirmed|not[\s_-]*confirmed|pending|non confirmé/;
const INSCRIT = /^(subscribed|active|confirmed|opted?[\s_-]*in|abonné|inscrit|actif|confirmé)/;
const VIDE = /^(|n\/a|null|none|-+)$/, NON = /^(no|n|false|0|non|never)$/, OUI = /^(yes|y|true|1|oui)$/;
function lireAccord(type: Accord, valeur: string): 'unsubscribed' | 'unconfirmed' | null {
  const s = valeur.toLowerCase();
  if (VIDE.test(s)) return null;
  if (PARTI.test(s)) return 'unsubscribed';
  if (EN_ATTENTE.test(s)) return 'unconfirmed';
  if (INSCRIT.test(s)) return null;
  // Une colonne de refus se remplit d'un oui, d'une date ou d'un motif ; une colonne d'accord, d'une date ou d'une adresse IP.
  if (type === 'refus') return NON.test(s) ? null : 'unsubscribed';
  if (NON.test(s)) return 'unsubscribed';
  // Un statut qu'on ne connaît pas n'est pas un oui.
  return type === 'accord' || OUI.test(s) ? null : 'unconfirmed';
}
// Un simple « Status » parle parfois d'autre chose (Lead, Client) : il ne compte que si l'un de ses mots parle d'e-mails.
const parleDEmails = (valeurs: string[]): boolean => valeurs.some((v) => { const s = v.trim().toLowerCase(); return PARTI.test(s) || EN_ATTENTE.test(s) || INSCRIT.test(s); });

const cle = (s: string) => s.trim().toLowerCase().replace(/[_\s]+/g, ' ');

export interface ResultatImport {
  lus: number; crees: number; completes: number; ignores: number; champs: string[]; erreur?: string;
  /** Ajoutés, mais pas sûrs de vouloir nos e-mails : ils attendent une confirmation. */
  attente: number;
}

export async function importerContacts(texte: string, o: { tag?: string; indicatif?: string }): Promise<ResultatImport> {
  const vide: ResultatImport = { lus: 0, crees: 0, completes: 0, ignores: 0, champs: [], attente: 0 };
  const lignes = lireCsv(texte);
  if (lignes.length < 2) return { ...vide, erreur: 'This file has no rows. The first row must name the columns.' };
  if (lignes.length > 20_000) return { ...vide, erreur: 'This file has more than 20,000 rows. Split it and import each part.' };
  const entetes = lignes[0].map(cle);
  const perso = await champsPersonnalises();
  const place = (k: string) => entetes.findIndex((e) => COLONNES[k].includes(e));
  const col = { email: place('email'), phone: place('phone'), first: place('first_name'), last: place('last_name'), name: place('name'), tags: place('tags') };
  const accords = entetes.flatMap((e, i) => { const type = accordDe(e); return type && (!/^statu[st]$/.test(e) || parleDEmails(lignes.slice(1).map((l) => l[i] ?? ''))) ? [{ type, i }] : []; });
  if (col.email < 0 && col.phone < 0) return { ...vide, erreur: 'No “Email” or “Phone” column was found in the first row.' };
  const champs = perso.map((c) => ({ c, i: entetes.findIndex((e) => e === cle(c.key) || e === cle(c.label)) })).filter((x) => x.i >= 0);
  const tag = o.tag?.trim() ? await tagParNom(o.tag) : null;
  const r: ResultatImport = { ...vide, champs: champs.map((x) => x.c.label) };

  for (const l of lignes.slice(1)) {
    r.lus++;
    const v = (i: number) => (i >= 0 ? (l[i] ?? '').trim() : '');
    const email = normaliserEmail(v(col.email));
    const phone = telephoneImporte(v(col.phone), o.indicatif);
    if (!email && !phone) { r.ignores++; continue; }
    const complet = v(col.name).split(/\s+/).filter(Boolean);
    const { contact, cree } = await enregistrerContact({
      email, phone, source: 'import',
      first_name: v(col.first) || complet[0] || null,
      last_name: v(col.last) || complet.slice(1).join(' ') || null,
      fields: Object.fromEntries(champs.map(({ c, i }) => [c.key, v(i)]).filter(([, x]) => x !== '')),
    });
    if (cree) r.crees++; else r.completes++;
    // Un désinscrit du fichier le devient ici ; l'inverse n'existe pas : un fichier ne réinscrit personne.
    // Une adresse jamais confirmée attend sa confirmation, sauf si la personne reçoit déjà nos e-mails.
    const etats = accords.map((a) => lireAccord(a.type, v(a.i)));
    const etat = etats.includes('unsubscribed') ? 'unsubscribed' : etats.includes('unconfirmed') ? 'unconfirmed' : null;
    if (etat && contact.email_status === 'active' && (etat === 'unsubscribed' || cree)) await changerStatutEmail(contact.id, etat, { source: 'import' });
    if (etat === 'unconfirmed' && cree && email) r.attente++;
    if (tag) await ajouterTag(contact.id, { id: tag.id });
    for (const t of v(col.tags).split(/[,;|]/).map((x) => x.trim()).filter(Boolean).slice(0, 20)) await ajouterTag(contact.id, { name: t });
  }
  return r;
}
