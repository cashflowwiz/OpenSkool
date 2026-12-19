// L'envoi d'un e-mail à un contact, pour tout le studio.
// - Marketing (broadcast, sequence, automation) : seulement aux contacts « active », avec l'adresse postale et le lien de
//   désinscription au pied, les en-têtes de désinscription en un clic (RFC 8058), le pixel et les liens suivis.
// - Service (transactional) : part même à un désinscrit, sauf vers une adresse en erreur ; ni pixel, ni lien suivi, ni
//   désinscription.
import 'server-only';
import { envoyer, type Mail } from '../../mail';
import { marque } from '../../marque';
import { siteUrl } from '../../config';
import { contactParId, type Contact } from '../contacts';
import { lireExpediteur, type Expediteur } from '../expediteur';
import { planifier } from '../taches';
import { rendreEmail } from './rendu';
import { valeursDe, type Valeurs } from './variables';
import { lienPreferences, lienSuivi, lienUnClic, pixel } from './liens';
import { avecPatience, classer, essais, ESSAIS_MAX, marquerEchec, marquerEnvoye, prendre, marquerRefuse, repriseDans, reserver, type Echec } from './registre';

export interface EmailContact {
  subject: string;
  preview?: string;
  /** Markdown, avec les variables {{first_name|there}}, {{email}}… */
  body_md: string;
  /** transactional (reçu, accès) part même à un désinscrit ; les autres respectent email_status. */
  kind: 'broadcast' | 'sequence' | 'automation' | 'transactional';
  /** La newsletter, l'étape de séquence ou l'automatisation d'où vient l'e-mail. */
  ref_id?: string | null;
  /** Le même envoi rejoué avec la même clé ne part qu'une fois. */
  cle?: string;
}

export type ResultatEnvoi = { statut: 'sent' | 'skipped' | 'failed'; messageId: string | null; raison?: string };

export const SANS_ADRESSE = 'No postal address set in Studio settings.';
const marketing = (kind: string) => kind !== 'transactional';

// Ce que tous les e-mails d'un même lot partagent : lu une fois.
export interface Contexte { marque: string; expediteur: Expediteur }
export async function contexteEmail(): Promise<Contexte> {
  const [m, e] = await Promise.all([marque(), lireExpediteur()]);
  return { marque: e.nom || m.nom, expediteur: e };
}
export async function adressePostalePosee(): Promise<boolean> {
  return Boolean((await lireExpediteur()).adresse_postale.trim());
}

export function refusEmail(c: Contact, kind: string): string | null {
  if (!c.email) return 'No email address';
  if (c.email_status === 'bounced') return 'This address bounced';
  if (!marketing(kind)) return null;
  return { active: null, unconfirmed: 'Email not confirmed', unsubscribed: 'Unsubscribed', complained: 'Marked an email as spam' }[c.email_status];
}

export async function envoyerEmailAuContact(contactId: string, m: EmailContact): Promise<ResultatEnvoi> {
  const c = await contactParId(contactId);
  if (!c) return { statut: 'skipped', messageId: null, raison: 'Contact not found' };
  const ctx = await contexteEmail();
  const refus = refusEmail(c, m.kind);
  // Rien n'est noté : le même envoi pourra partir une fois l'adresse réglée.
  if (!refus && marketing(m.kind) && !ctx.expediteur.adresse_postale.trim()) return { statut: 'skipped', messageId: null, raison: SANS_ADRESSE };
  // Le texte d'une newsletter ou d'une étape se relit à sa source ; celui d'un envoi isolé est gardé.
  const garde = m.kind === 'automation' || m.kind === 'transactional' ? m.body_md : null;
  const r = await reserver({ contact_id: c.id, channel: 'email', kind: m.kind, ref_id: m.ref_id, cle: m.cle, subject: m.subject, body: garde, refus });
  if (!r.aEnvoyer) return r.resultat;
  return (await livrerEmail(r.id, c, m, ctx)).resultat;
}

// Envoie un message déjà pris. Par défaut, un message pas parti est replanifié ; un lot de newsletter (`lot`) gère
// lui-même ses reprises et lit `echec`.
export async function livrerEmail(id: string, c: Contact, m: EmailContact, ctx: Contexte, opts: { lot?: boolean } = {}): Promise<{ resultat: ResultatEnvoi; echec?: Echec }> {
  let ref: string | null = null, subject = m.subject;
  try {
    const mail = composerEmail(c.email!, c.token, valeursDe(c), m, ctx, id);
    subject = mail.subject;
    ref = await avecPatience(() => envoyer(mail));
  } catch (e) {
    const echec = classer(e);
    if (opts.lot && echec.sorte === 'reprendre') return { resultat: { statut: 'failed', messageId: id, raison: echec.message }, echec };
    const n = await essais(id);
    const quand = echec.sorte === 'reprendre' && n < ESSAIS_MAX ? new Date(Date.now() + repriseDans(n - 1)) : null;
    await marquerEchec(id, echec.message, quand);
    if (quand) await planifier('messages.renvoyer', { id, contact_id: c.id, m }, quand, `renvoyer:${id}:${n}`);
    return { resultat: { statut: 'failed', messageId: id, raison: echec.message }, echec };
  }
  await marquerEnvoye(id, ref, { subject });
  return { resultat: { statut: 'sent', messageId: id } };
}

// La reprise d'un message que le service n'avait pas pris (tâche messages.renvoyer).
export async function renvoyerEmail(id: string, contactId: string, m: EmailContact): Promise<void> {
  const c = await contactParId(contactId);
  if (!c || !(await prendre(id))) return;
  const refus = refusEmail(c, m.kind);
  if (refus) return marquerRefuse(id, refus);
  await livrerEmail(id, c, m, await contexteEmail());
}

// L'e-mail prêt à partir. Sans messageId (un essai à soi-même) : ni pixel, ni liens suivis.
export function composerEmail(to: string, jeton: string | null, valeurs: Valeurs, m: EmailContact, ctx: Contexte, messageId: string | null): Mail {
  const commercial = marketing(m.kind);
  const suivi = commercial && messageId !== null;
  const desinscription = jeton ? lienPreferences(jeton, messageId) : `${siteUrl()}/`;
  const r = rendreEmail({
    subject: m.subject, preview: m.preview, body_md: m.body_md, valeurs: { ...valeurs, unsubscribe_url: desinscription },
    marque: ctx.marque, site: siteUrl(),
    pied: commercial ? { adresse: ctx.expediteur.adresse_postale.trim(), desinscription } : null,
    lien: suivi ? (url) => lienSuivi(messageId, url) : undefined,
    pixel: suivi ? pixel(messageId) : null,
  });
  return {
    to, subject: r.subject, html: r.html, text: r.text, flux: commercial ? 'annonce' : 'transactionnel',
    ...(ctx.expediteur.nom || ctx.expediteur.email ? { from: { nom: ctx.expediteur.nom || undefined, email: ctx.expediteur.email || undefined } } : {}),
    ...(ctx.expediteur.repondre_a ? { replyTo: ctx.expediteur.repondre_a } : {}),
    ...(commercial && jeton ? { headers: { 'List-Unsubscribe': `<${lienUnClic(jeton, messageId)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
  };
}
