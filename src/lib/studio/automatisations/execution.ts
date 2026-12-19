// Ce que fait chaque étape d'action. Le moteur garantit qu'une étape terminée ne repasse jamais ici ; une étape
// interrompue en plein travail (serveur arrêté) peut y revenir, donc chaque action porte une clé ou se répète sans effet.
import 'server-only';
import { q, one } from '../../db';
import { dateHeure } from '../../format';
import { envoyer } from '../../mail';
import { offrirAcces, accueillir } from '../../paiements/commandes';
import { emettre } from '../evenements';
import { ajouterTag, retirerTag, type Contact } from '../contacts';
import { champsPersonnalises, lireValeur } from '../contacts-outils/champs';
import { envoyerEmailAuContact, type ResultatEnvoi } from '../messages/envoi';
import { envoyerSmsAuContact } from '../sms/envoi';
import { inscrireSequence, sortirSequence } from '../messages/sequences';
import { appelerAdresse, AppelRefuse } from '../webhooks/appel';
import { contactPourEnvoi } from '../webhooks/contenu';
import type { Etape } from './modele';
import { adressesEquipe } from './problemes';

export interface Resultat {
  statut: 'done' | 'skipped' | 'failed';
  raison?: string;
  donnees?: Record<string, unknown>;
  /** L'échec peut passer tout seul (réseau, serveur en face) : le moteur réessaie plus tard. */
  reessayer?: boolean;
}
export interface Contexte {
  contact: Contact;
  passage: string;
  essai: boolean;
  automatisation: { id: string; name: string };
  /** Entrer dans une autre automatisation (fourni par le moteur). */
  commencer: (automatisation: string) => Promise<string | null>;
}

/** Les actions qu'on ne peut pas répéter sans double effet : interrompues, elles ne repartent pas. */
export const SANS_REPRISE: ReadonlySet<string> = new Set(['notify_team', 'call_url']);

const FAIT: Resultat = { statut: 'done' };
const perdu = (quoi: string): Resultat => ({ statut: 'failed', raison: `This ${quoi} no longer exists.` });
// Un envoi accepté peut attendre l'ouverture des heures permises (SMS) : sa date se lit dans le parcours.
const precision = (raison: string | undefined): string | undefined => {
  const quand = /^waits until (\S+)$/.exec(raison ?? '')?.[1];
  return quand ? `Goes out ${dateHeure(quand)}.` : undefined;
};
const envoi = (r: ResultatEnvoi): Resultat => ({
  statut: r.statut === 'sent' ? 'done' : r.statut, raison: r.statut === 'sent' ? precision(r.raison) : r.raison, reessayer: r.statut === 'failed',
  donnees: r.messageId ? { message_id: r.messageId } : undefined,
});

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// Les variables d'un message à l'équipe : {{email}}, {{first_name|Someone}}, {{ma_cle}}.
export function remplir(texte: string, c: Contact): string {
  const valeurs: Record<string, unknown> = { ...c.fields, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, source: c.source };
  return texte.replace(/\{\{\s*([a-z][a-z0-9_]{0,39})\s*(?:\|([^{}]*))?\}\}/g, (_, cle: string, defaut?: string) => {
    const v = Object.prototype.hasOwnProperty.call(valeurs, cle) ? valeurs[cle] : null;
    return v === null || v === undefined || v === '' ? defaut ?? '' : String(v);
  });
}

async function remplirChamp(c: Contact, cle: string, valeur: string): Promise<Resultat> {
  if (cle === 'first_name' || cle === 'last_name') {
    const v = valeur.trim().replace(/[\r\n<>]/g, '').slice(0, 80) || null;
    const r = await q(`update contacts set ${cle} = $2, updated_at = now() where id = $1 and ${cle} is distinct from $2 returning id`, [c.id, v]);
    if (r.length) await emettre(c.id, 'contact.updated', { fields: [cle] });
    return FAIT;
  }
  const champ = (await champsPersonnalises()).find((x) => x.key === cle);
  if (!champ) return perdu('field');
  const v = lireValeur(champ, valeur);
  if (v === undefined) return { statut: 'failed', raison: `“${valeur}” doesn’t fit the field ${champ.label}.` };
  const r = await q(`update contacts set fields = jsonb_set(fields, array[$2::text], $3::text::jsonb), updated_at = now()
                     where id = $1 and fields->($2::text) is distinct from $3::text::jsonb returning id`, [c.id, cle, JSON.stringify(v)]);
  if (r.length) await emettre(c.id, 'contact.updated', { fields: [cle] });
  return FAIT;
}

export async function executer(e: Etape, x: Contexte): Promise<Resultat> {
  const c = x.contact;
  const commun = { kind: 'automation' as const, ref_id: x.automatisation.id, cle: `automation:${x.passage}:${e.id}` };
  switch (e.type) {
    case 'send_email': return envoi(await envoyerEmailAuContact(c.id, { ...commun, subject: e.subject, preview: e.preview || undefined, body_md: e.body_md }));
    case 'send_sms': return envoi(await envoyerSmsAuContact(c.id, { ...commun, body: e.body }));
    case 'add_tag': case 'remove_tag': {
      if (!e.tag_id || !(await one(`select 1 from tags where id = $1`, [e.tag_id]))) return perdu('tag');
      if (e.type === 'add_tag') await ajouterTag(c.id, { id: e.tag_id });
      else await retirerTag(c.id, e.tag_id);
      return FAIT;
    }
    case 'enroll_sequence': case 'leave_sequence': {
      if (!e.sequence_id || !(await one(`select 1 from sequences where id = $1`, [e.sequence_id]))) return perdu('sequence');
      if (e.type === 'enroll_sequence') {
        const entre = await inscrireSequence(c.id, e.sequence_id);
        return entre ? FAIT : { statut: 'skipped', raison: 'Already in this sequence.' };
      }
      await sortirSequence(c.id, e.sequence_id);
      return FAIT;
    }
    case 'set_field': return remplirChamp(c, e.field, e.value);
    case 'give_course': {
      const p = e.course_id ? await one<{ id: string; title: string }>(`select id, title from products where id = $1`, [e.course_id]) : null;
      if (!p) return perdu('course');
      if (!c.email) return { statut: 'skipped', raison: 'This contact has no email address.' };
      // La même commande si l'étape est reprise : l'accès n'est donné qu'une fois.
      const r = await offrirAcces(c.email, `formation:${p.id}`, p.title, `auto_${x.passage.replaceAll('-', '')}_${e.id}`);
      if (!r.gardee) return { statut: 'failed', raison: 'The access could not be given.', reessayer: true };
      if (r.userId) await q(`update contacts set user_id = $2 where id = $1 and user_id is null`, [c.id, r.userId]);
      if (!r.nouveauxProduits.length) return { statut: 'skipped', raison: 'Already had access to this course.' };
      await accueillir(r, e.welcome);
      await emettre(c.id, 'course.access_granted', { course_id: p.id, title: p.title });
      return FAIT;
    }
    case 'notify_team': {
      const sujet = remplir(e.subject, c).replace(/[\r\n]+/g, ' ').slice(0, 200);
      const corps = remplir(e.body, c) || `${[c.first_name, c.last_name].filter(Boolean).join(' ')} ${c.email ?? c.phone ?? ''}`.trim();
      const html = `<div style="font:15px/1.6 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;color:#1d1d1f">${echapper(corps).replace(/\r?\n/g, '<br>')}</div>`;
      const rates: string[] = [];
      let partis = 0;
      for (const to of adressesEquipe(e.to).slice(0, 5)) {
        try { await envoyer({ to, subject: sujet, html, text: corps, flux: 'transactionnel' }); partis++; }
        catch (err) { rates.push(`${to}: ${(err as Error).message}`); }
      }
      // On ne réessaie que si personne ne l'a reçu : sinon les autres le recevraient deux fois.
      if (!rates.length) return FAIT;
      return { statut: partis ? 'done' : 'failed', raison: `Not sent to ${rates.join(' ; ')}`.slice(0, 300), reessayer: !partis };
    }
    case 'call_url': {
      const corps = JSON.stringify({ type: 'automation.step', created_at: new Date().toISOString(), automation: x.automatisation, test: x.essai || undefined, contact: await contactPourEnvoi(c.id) });
      try {
        const r = await appelerAdresse(e.url, corps, { 'Idempotency-Key': `${x.passage}:${e.id}` });
        if (r.statut >= 200 && r.statut < 300) return { statut: 'done', donnees: { http: r.statut } };
        // 4xx : la requête ne plaira pas davantage plus tard, sauf 408 et 429.
        return { statut: 'failed', raison: `The server answered ${r.statut}.`, reessayer: r.statut >= 500 || r.statut === 408 || r.statut === 429 };
      } catch (err) {
        return { statut: 'failed', raison: (err as Error).message, reessayer: !(err instanceof AppelRefuse) };
      }
    }
    case 'start_automation': {
      if (x.essai) return { statut: 'skipped', raison: 'Not started during a test.' };
      const refus = e.automation_id ? await x.commencer(e.automation_id) : 'This automation no longer exists.';
      return refus ? { statut: 'skipped', raison: refus } : FAIT;
    }
    default: return FAIT;
  }
}
