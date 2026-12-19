// L'import d'un fichier de contacts : la première ligne nomme les colonnes, reconnues quel que soit leur nom courant.
// Un contact déjà connu est complété, jamais écrasé par du vide, et un désinscrit le reste.
import 'server-only';
import { normaliserEmail } from '../../securite';
import { enregistrerContact, ajouterTag, changerStatutEmail, normaliserTelephone, tagParNom } from '../contacts';
import { champsPersonnalises } from './champs';
import { lireCsv } from './csv';

const COLONNES: Record<string, string[]> = {
  email: ['email', 'e-mail', 'email address', 'mail', 'adresse e-mail', 'adresse email', 'correo'],
  phone: ['phone', 'phone number', 'mobile', 'telephone', 'tel', 'téléphone', 'cell'],
  first_name: ['first name', 'firstname', 'first', 'prenom', 'prénom', 'given name'],
  last_name: ['last name', 'lastname', 'last', 'surname', 'nom', 'nom de famille', 'family name'],
  name: ['name', 'full name', 'nom complet'],
  tags: ['tags', 'tag', 'étiquettes'],
  statut: ['status', 'email status', 'subscribed', 'unsubscribed', 'statut'],
};

const cle = (s: string) => s.trim().toLowerCase().replace(/[_\s]+/g, ' ');

export interface ResultatImport { lus: number; crees: number; completes: number; ignores: number; champs: string[]; erreur?: string }

export async function importerContacts(texte: string, o: { tag?: string; indicatif?: string }): Promise<ResultatImport> {
  const vide: ResultatImport = { lus: 0, crees: 0, completes: 0, ignores: 0, champs: [] };
  const lignes = lireCsv(texte);
  if (lignes.length < 2) return { ...vide, erreur: 'This file has no rows. The first row must name the columns.' };
  if (lignes.length > 20_000) return { ...vide, erreur: 'This file has more than 20,000 rows. Split it and import each part.' };
  const entetes = lignes[0].map(cle);
  const perso = await champsPersonnalises();
  const place = (k: string) => entetes.findIndex((e) => COLONNES[k].includes(e));
  const col = { email: place('email'), phone: place('phone'), first: place('first_name'), last: place('last_name'), name: place('name'), tags: place('tags'), statut: place('statut') };
  if (col.email < 0 && col.phone < 0) return { ...vide, erreur: 'No “Email” or “Phone” column was found in the first row.' };
  const champs = perso.map((c) => ({ c, i: entetes.findIndex((e) => e === cle(c.key) || e === cle(c.label)) })).filter((x) => x.i >= 0);
  const tag = o.tag?.trim() ? await tagParNom(o.tag) : null;
  const r: ResultatImport = { ...vide, champs: champs.map((x) => x.c.label) };

  for (const l of lignes.slice(1)) {
    r.lus++;
    const v = (i: number) => (i >= 0 ? (l[i] ?? '').trim() : '');
    const email = normaliserEmail(v(col.email));
    const phone = normaliserTelephone(v(col.phone), o.indicatif);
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
    const s = v(col.statut).toLowerCase();
    const parti = entetes[col.statut] === 'unsubscribed' ? /^(yes|true|1|oui)$/.test(s)
      : entetes[col.statut] === 'subscribed' ? /^(no|false|0|non)$/.test(s) : /unsubscribed|désinscrit|bounced|complained/.test(s);
    if (parti && contact.email_status === 'active') await changerStatutEmail(contact.id, 'unsubscribed', { source: 'import' });
    if (tag) await ajouterTag(contact.id, { id: tag.id });
    for (const t of v(col.tags).split(/[,;|]/).map((x) => x.trim()).filter(Boolean).slice(0, 20)) await ajouterTag(contact.id, { name: t });
  }
  return r;
}
