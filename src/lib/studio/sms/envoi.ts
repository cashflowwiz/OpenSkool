// L'envoi d'un SMS à un contact, pour tout le studio.
// - Marketing (broadcast, sequence, automation) : seulement à ceux qui ont donné leur accord, aux heures permises dans leur
//   pays, avec la ligne de désinscription. Hors des heures, le message attend l'ouverture suivante.
// - Service et réponse (transactional, reply) : jamais à quelqu'un qui a dit STOP.
import 'server-only';
import { randomInt } from 'node:crypto';
import type { ResultatEnvoi } from '../messages/envoi';
import { q, one } from '../../db';
import { fuseau, siteUrl } from '../../config';
import { changerStatutSms, contactParId, type Contact } from '../contacts';
import { planifier } from '../taches';
import { remplacer, valeursDe, type Valeurs } from '../messages/variables';
import { avecPatience, classer, essais, ESSAIS_MAX, marquerEchec, marquerEnvoye, marquerRefuse, prendre, repriseDans, reserver, type Echec } from '../messages/registre';
import { rendreOuEchouer, type Broadcast } from '../messages/broadcasts';
import { avecMention, lisser, LONGUEUR_MAX, taille } from './segments';
import { langueDe, lieuDe } from './pays';
import { ouverturePour } from './heures';
import { lireExpediteurSms, lireHeures, recoitReponses } from './reglages';
import { envoyerSms } from './twilio';

export interface SmsContact {
  /** Texte, avec les variables {{first_name|there}}… */
  body: string;
  kind: 'broadcast' | 'sequence' | 'automation' | 'transactional' | 'reply';
  ref_id?: string | null;
  cle?: string;
}

const marketing = (kind: string) => kind === 'broadcast' || kind === 'sequence' || kind === 'automation';

export function refusSms(c: Contact, kind: string): string | null {
  if (!c.phone) return 'No phone number';
  if (c.sms_status === 'opted_out') return 'Stopped SMS';
  return marketing(kind) && c.sms_status !== 'opted_in' ? 'Has not agreed to SMS' : null;
}

// La date à laquelle ce contact pourra recevoir un SMS de marketing, ou null si c'est maintenant (ou jamais).
export async function attenteSms(c: Contact): Promise<Date | null> {
  if (refusSms(c, 'sequence')) return null;
  const maintenant = new Date(), t = ouverturePour(c.phone!, await lireHeures(), fuseau(), maintenant);
  return t.getTime() > maintenant.getTime() ? t : null;
}

// Le lien court d'arrêt des SMS, propre à chaque contact.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export async function lienArret(contactId: string): Promise<string> {
  for (;;) {
    const deja = await one<{ code: string }>(`select code from sms_codes where contact_id = $1`, [contactId]);
    if (deja) return `${siteUrl()}/e/s/${deja.code}`;
    const code = Array.from({ length: 9 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    await q(`insert into sms_codes (code, contact_id) values ($1, $2) on conflict do nothing`, [code, contactId]);
  }
}
export async function contactParCode(code: unknown): Promise<Contact | null> {
  if (typeof code !== 'string' || !/^[A-Za-z0-9]{9}$/.test(code)) return null;
  const r = await one<{ contact_id: string }>(`select contact_id from sms_codes where code = $1`, [code]);
  return r ? contactParId(r.contact_id) : null;
}

async function composer(c: Contact, body: string, kind: string): Promise<string> {
  const texte = lisser(remplacer(body, valeursDe(c)));
  if (!marketing(kind)) return texte;
  const lien = recoitReponses(await lireExpediteurSms()) ? null : await lienArret(c.id);
  return avecMention(texte, langueDe(lieuDe(c.phone!).pays), lien);
}

// Un essai à son propre numéro : le SMS tel que le recevrait quelqu'un du même pays.
export async function composerEssai(body: string, telephone: string, valeurs: Valeurs): Promise<string> {
  const lien = recoitReponses(await lireExpediteurSms()) ? null : `${siteUrl()}/e/s/xxxxxxxxx`;
  return avecMention(lisser(remplacer(body, valeurs)), langueDe(lieuDe(telephone).pays), lien);
}

export async function envoyerSmsAuContact(contactId: string, m: SmsContact): Promise<ResultatEnvoi> {
  const c = await contactParId(contactId);
  if (!c) return { statut: 'skipped', messageId: null, raison: 'Contact not found' };
  const refus = refusSms(c, m.kind);
  const texte = refus ? lisser(remplacer(m.body, valeursDe(c))) : await composer(c, m.body, m.kind);
  const attendre = !refus && marketing(m.kind) ? await attenteSms(c) : null;
  const r = await reserver({ contact_id: c.id, channel: 'sms', kind: m.kind, ref_id: m.ref_id, cle: m.cle, body: texte, segments: taille(texte).segments, refus, attendre });
  if (!r.aEnvoyer) {
    // Posée aussi quand l'envoi est rejoué : une seule tâche par message, quoi qu'il arrive.
    if (attendre && r.resultat.statut === 'sent' && r.resultat.messageId && r.resultat.raison?.startsWith('waits')) await planifier('sms.envoyer', { id: r.resultat.messageId }, attendre, `sms:${r.resultat.messageId}:${attendre.getTime()}`);
    return r.resultat;
  }
  return (await livrerSms(r.id, c, texte)).resultat;
}

async function livrerSms(id: string, c: Contact, texte: string, opts: { lot?: boolean } = {}): Promise<{ resultat: ResultatEnvoi; echec?: Echec }> {
  try {
    if (texte.length > LONGUEUR_MAX) throw Object.assign(new Error(`Too long: ${texte.length} characters, ${LONGUEUR_MAX} at most.`), { http: 400 });
    if (!texte) throw Object.assign(new Error('This message is empty.'), { http: 400 });
    const p = await avecPatience(() => envoyerSms(c.phone!, texte, id));
    await marquerEnvoye(id, p.ref, { segments: p.segments });
    return { resultat: { statut: 'sent', messageId: id } };
  } catch (e) {
    const echec = classer(e);
    // Twilio a bloqué ce numéro après un STOP que nous n'avions pas reçu.
    if ((e as { code?: number }).code === 21610) await changerStatutSms(c.id, 'opted_out', { source: 'Twilio' });
    if (opts.lot && echec.sorte === 'reprendre') return { resultat: { statut: 'failed', messageId: id, raison: echec.message }, echec };
    const n = await essais(id);
    const quand = echec.sorte === 'reprendre' && n < ESSAIS_MAX ? new Date(Date.now() + repriseDans(n - 1)) : null;
    await marquerEchec(id, echec.message, quand);
    if (quand) await planifier('sms.envoyer', { id }, quand, `sms:${id}:${quand.getTime()}`);
    return { resultat: { statut: 'failed', messageId: id, raison: echec.message }, echec };
  }
}

// La tâche sms.envoyer : un SMS qui attendait son heure, ou que Twilio n'avait pas pris. L'accord et l'heure se
// revérifient au moment de partir.
export async function envoyerEnAttente(id: string): Promise<void> {
  const m = await one<{ contact_id: string; kind: string; body: string; status: string; claimed_at: string | null; retry_at: string | null }>(
    `select contact_id, kind, body, status, claimed_at, retry_at from messages_out where id = $1 and channel = 'sms'`, [id]);
  if (!m || !((m.status === 'queued' && !m.claimed_at) || (m.status === 'failed' && m.retry_at))) return;
  const c = await contactParId(m.contact_id);
  const refus = c ? refusSms(c, m.kind) : 'Contact not found';
  if (!refus && marketing(m.kind)) {
    const t = await attenteSms(c!);
    if (t) {
      await q(`update messages_out set status = 'queued', claimed_at = null, retry_at = null, hold_until = $2 where id = $1`, [id, t.toISOString()]);
      return planifier('sms.envoyer', { id }, t, `sms:${id}:${t.getTime()}`);
    }
  }
  if (!(await prendre(id))) return;
  if (refus) return marquerRefuse(id, refus);
  await livrerSms(id, c!, m.body);
}

// Envoie une ligne d'un envoi à une liste (src/lib/studio/messages/broadcasts.ts). Hors des heures, la ligne attend.
export async function facteurSms(b: Broadcast): Promise<(id: string, contactId: string) => Promise<Echec | null>> {
  return async (id, contactId) => {
    const c = await contactParId(contactId);
    const refus = c ? refusSms(c, 'broadcast') : 'Contact not found';
    if (!c || refus) { if (await prendre(id)) await marquerRefuse(id, refus!); return null; }
    const t = await attenteSms(c);
    if (t) { await q(`update messages_out set hold_until = $2 where id = $1 and status = 'queued' and claimed_at is null`, [id, t.toISOString()]); return null; }
    const texte = await composer(c, b.body_md, 'broadcast');
    if (!(await prendre(id))) return null;
    await q(`update messages_out set body = $2, segments = $3 where id = $1`, [id, texte, taille(texte).segments]);
    const r = await livrerSms(id, c, texte, { lot: true });
    return r.echec?.sorte === 'reprendre' ? rendreOuEchouer(id, r.echec) : null;
  };
}
