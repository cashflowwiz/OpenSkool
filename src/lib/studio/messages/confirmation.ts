// La double confirmation : un formulaire qui la demande ne rend le contact actif qu'après un clic sur le bouton de la
// page /e/confirmer. La séquence du formulaire ne part qu'à ce moment-là.
import 'server-only';
import { q } from '../../db';
import { limiter } from '../../securite';
import { changerStatutEmail, contactParId, type PreuveAccord } from '../contacts';
import { envoyerEmailAuContact } from './envoi';
import { lienConfirmer, estUuid } from './liens';
import { inscrireSequence } from './sequences';

const TEXTE_BOUTON = 'Confirm my email';

// Reçu avec form.submitted quand data.double_optin vaut true.
export async function demanderConfirmation(contactId: string, evenementId: number, sequence: unknown): Promise<void> {
  const c = await contactParId(contactId);
  if (!c?.email) return;
  // Une adresse déjà confirmée n'a rien à refaire : sa séquence part tout de suite.
  if (c.email_status === 'active') { if (estUuid(sequence)) await inscrireSequence(c.id, sequence); return; }
  if (c.email_status === 'bounced' || c.email_status === 'complained') return;
  // Un formulaire public ne doit pas pouvoir inonder l'adresse de quelqu'un d'autre.
  if (!(await limiter(`confirmation:${c.id}`, 4, 3600))) return;
  await envoyerEmailAuContact(c.id, {
    kind: 'transactional', cle: `confirmation:${evenementId}`,
    subject: 'Confirm your email address',
    body_md: `Hi {{first_name|there}},\n\nConfirm that {{email}} is your address to get what you signed up for.\n\n[${TEXTE_BOUTON}](${lienConfirmer(c.token)} "button")\n\nIf you didn't sign up, ignore this email: nothing will be sent to you.`,
  });
}

// Le clic sur le bouton de la page.
export async function confirmer(contactId: string, preuve: PreuveAccord): Promise<void> {
  const c = await contactParId(contactId);
  if (!c || c.email_status === 'bounced' || c.email_status === 'complained') return;
  const sequences = await sequencesEnAttente(contactId);
  if (c.email_status !== 'active') await changerStatutEmail(contactId, 'active', preuve);
  for (const s of sequences) await inscrireSequence(contactId, s);
}

// Reçu avec email.confirmed : le même travail, pour une confirmation interrompue ou faite ailleurs (fiche du contact).
export async function apresConfirmation(contactId: string, evenementId: number): Promise<void> {
  for (const s of await sequencesEnAttente(contactId, evenementId)) await inscrireSequence(contactId, s);
}

// Les séquences des formulaires remplis depuis la dernière confirmation ou désinscription.
async function sequencesEnAttente(contactId: string, avant = Number.MAX_SAFE_INTEGER): Promise<string[]> {
  const rows = await q<{ sequence: string }>(
    `select distinct data->>'sequence' as sequence from events where contact_id = $1 and type = 'form.submitted' and data->>'double_optin' = 'true' and data->>'sequence' is not null
       and at > now() - interval '60 days'
       and id < $2 and id > coalesce((select max(id) from events where contact_id = $1 and id < $2 and type in ('email.confirmed','email.unsubscribed')), 0)`, [contactId, avant]);
  return rows.map((r) => r.sequence).filter(estUuid);
}
