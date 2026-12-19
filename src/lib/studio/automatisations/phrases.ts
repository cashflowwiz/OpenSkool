// Une automatisation dite en clair : « Tag Lead is added », « Wait 2 days », « Has tag Customer? ».
// Sans import serveur : les cartes de l'éditeur et les listes disent la même chose.
import { aplatir } from './arbre';
import { CHAMPS_DE_BASE, type Choix, type Condition, type Declencheur, type Etape, type EtapeDe, type Unite } from './modele';

const JOURS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const JOURS_COURTS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Le nom d'une chose choisie : « … » tant que rien n'est choisi, « (deleted) » quand elle n'existe plus.
function nom<T extends { id: string }>(liste: T[], id: string | null | undefined, lire: (x: T) => string): string {
  if (!id) return '…';
  const x = liste.find((y) => y.id === id);
  return x ? lire(x) : '(deleted)';
}
export const nomTag = (c: Choix, id: string | null | undefined) => nom(c.tags, id, (x) => x.name);
export const nomOffre = (c: Choix, id: string | null | undefined) => nom(c.offres, id, (x) => x.name);
export const nomCours = (c: Choix, id: string | null | undefined) => nom(c.cours, id, (x) => x.title);
export const nomSequence = (c: Choix, id: string | null | undefined) => nom(c.sequences, id, (x) => x.name);
export const nomAutomatisation = (c: Choix, id: string | null | undefined) => nom(c.automatisations, id, (x) => x.name);
export function nomChamp(c: Choix, cle: string | undefined): string {
  if (!cle) return '…';
  return CHAMPS_DE_BASE.find((x) => x.key === cle)?.label ?? c.champs.find((x) => x.key === cle)?.label ?? '(deleted)';
}

export function duree(n: number, u: Unite): string {
  return `${n} ${n === 1 ? u.slice(0, -1) : u}`;
}

export function heure(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
export function dateLocale(at: string): string {
  if (!at) return '…';
  return `${new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${at}:00Z`))}, ${heure(at.slice(11))}`;
}

// L'e-mail du fil visé par un filtre : son objet, pour le reconnaître.
export function nomEmail(etapes: Etape[], id: string | null | undefined): string {
  if (!id) return '…';
  const e = aplatir(etapes).find((x) => x.id === id);
  return e?.type === 'send_email' ? `“${e.subject || 'No subject'}”` : '(deleted)';
}

const NOMS_ENVOI: Record<string, string> = { broadcast: 'a newsletter', sequence: 'a sequence', automation: 'an automation' };

export function phraseEvenement(d: Declencheur, c: Choix, etapes: Etape[] = []): string {
  const f = d.filter;
  const offre = f.offer_id ? nomOffre(c, f.offer_id) : null;
  const pour = offre ? ` for ${offre}` : '';
  const cours = f.course_id ? nomCours(c, f.course_id) : null;
  const ou = f.step_id ? ` on ${nom(c.pages, f.step_id, (x) => x.name)}` : f.funnel_id ? ` in ${nom(c.tunnels, f.funnel_id, (x) => x.name)}` : '';
  const email = f.email_step ? nomEmail(etapes, f.email_step) : `an email${f.kind ? ` from ${NOMS_ENVOI[f.kind]}` : ''}`;
  switch (d.type) {
    case 'contact.created': return 'A contact is created';
    case 'contact.updated': return f.field ? `${nomChamp(c, f.field)} changes` : 'A contact’s details change';
    case 'tag.added': return f.tag_id ? `Tag ${nomTag(c, f.tag_id)} is added` : 'Any tag is added';
    case 'tag.removed': return f.tag_id ? `Tag ${nomTag(c, f.tag_id)} is removed` : 'Any tag is removed';
    case 'affiliate.joined': return 'Becomes an affiliate';
    case 'form.submitted': return ou ? `Submits the form${ou}` : 'Submits any form';
    case 'page.visited': return ou ? `Visits a page${ou}` .replace('a page on ', '') : 'Visits any page';
    case 'sale.paid': return `Pays an order${pour}${f.funnel_id ? ` in ${nom(c.tunnels, f.funnel_id, (x) => x.name)}` : ''}`;
    case 'offer.purchased': return offre ? `Buys ${offre}` : 'Buys any offer';
    case 'upsell.accepted': return offre ? `Accepts the upsell ${offre}` : 'Accepts an upsell';
    case 'upsell.declined': return offre ? `Declines the upsell ${offre}` : 'Declines an upsell';
    case 'charge.succeeded': return `A payment succeeds${pour}`;
    case 'charge.failed': return `A payment fails${pour}`;
    case 'charge.refunded': return `A payment is refunded${pour}`;
    case 'subscription.started': return `A subscription starts${pour}`;
    case 'subscription.renewed': return `A subscription renews${pour}`;
    case 'subscription.past_due': return `A subscription payment fails${pour}`;
    case 'subscription.canceled': return `A subscription is canceled${pour}`;
    case 'email.opened': return `Opens ${email}`;
    case 'email.clicked': return `Clicks ${f.url ? `a link with “${f.url}”` : 'a link'} in ${email}`;
    case 'email.confirmed': return 'Confirms their email address';
    case 'email.unsubscribed': return 'Unsubscribes from emails';
    case 'email.bounced': return 'An email bounces';
    case 'sequence.enrolled': return f.sequence_id ? `Is added to the sequence ${nomSequence(c, f.sequence_id)}` : 'Is added to any sequence';
    case 'sequence.completed': return f.sequence_id ? `Finishes the sequence ${nomSequence(c, f.sequence_id)}` : 'Finishes any sequence';
    case 'sms.received': return f.text ? `Sends an SMS with “${f.text}”` : 'Sends an SMS';
    case 'sms.opted_in': return 'Agrees to receive SMS';
    case 'sms.opted_out': return 'Stops SMS';
    case 'course.access_granted': return cours ? `Gets access to ${cours}` : 'Gets access to any course';
    case 'course.access_revoked': return cours ? `Loses access to ${cours}` : 'Loses access to any course';
    case 'lesson.completed': return f.lesson_id ? `Completes ${nom(c.lecons, f.lesson_id, (x) => x.title)}` : cours ? `Completes a lesson of ${cours}` : 'Completes any lesson';
  }
}

// « SMS status » garde son sigle.
const enMinuscule = (s: string) => (/^[A-Z][^A-Z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const STATUT_EMAIL: Record<string, string> = { active: 'subscribed', unconfirmed: 'unconfirmed', unsubscribed: 'unsubscribed', bounced: 'bounced', complained: 'marked as spam' };
const STATUT_SMS: Record<string, string> = { none: 'never asked', opted_in: 'agreed', opted_out: 'stopped' };

export function phraseCondition(x: Condition, c: Choix, etapes: Etape[]): string {
  const n = x.not;
  switch (x.type) {
    case 'tag': return `${n ? 'Doesn’t have' : 'Has'} tag ${nomTag(c, x.tag_id)}`;
    case 'field': {
      const ch = nomChamp(c, x.field);
      if (x.op === 'set') return `${ch} is ${n ? 'empty' : 'filled in'}`;
      return x.op === 'contains' ? `${ch} ${n ? 'doesn’t contain' : 'contains'} “${x.value || '…'}”` : `${ch} is ${n ? 'not ' : ''}“${x.value || '…'}”`;
    }
    case 'bought': return `${n ? 'Hasn’t bought' : 'Bought'} ${x.any ? 'any offer' : nomOffre(c, x.offer_id)}`;
    case 'email_status': return `Email status is ${n ? 'not ' : ''}${STATUT_EMAIL[x.value]}`;
    case 'sms_status': return `SMS status is ${n ? 'not ' : ''}“${STATUT_SMS[x.value]}”`;
    case 'opened': return `${n ? 'Didn’t open' : 'Opened'} ${x.email_step ? nomEmail(etapes, x.email_step) : 'any email from here'}`;
    case 'clicked': return `${n ? 'Didn’t click' : 'Clicked'} ${x.email_step ? `in ${nomEmail(etapes, x.email_step)}` : 'in any email from here'}`;
  }
}

/** Le titre d'une carte, et ce qui le précise. `etapes` : tout le fil, pour nommer les e-mails visés. */
export function phraseEtape(e: Etape, c: Choix, etapes: Etape[]): { titre: string; detail?: string } {
  switch (e.type) {
    case 'send_email': return { titre: 'Send an email', detail: e.subject || undefined };
    case 'send_sms': return { titre: 'Send an SMS', detail: e.body || undefined };
    case 'add_tag': return { titre: `Add tag ${nomTag(c, e.tag_id)}` };
    case 'remove_tag': return { titre: `Remove tag ${nomTag(c, e.tag_id)}` };
    case 'enroll_sequence': return { titre: `Add to the sequence ${nomSequence(c, e.sequence_id)}` };
    case 'leave_sequence': return { titre: `Remove from the sequence ${nomSequence(c, e.sequence_id)}` };
    case 'set_field': if (c.champs.find((x) => x.key === e.field)?.type === 'checkbox') return { titre: `Set ${nomChamp(c, e.field)} to ${e.value === 'true' ? 'Yes' : 'No'}` };
      return { titre: e.field && !e.value ? `Empty ${nomChamp(c, e.field)}` : `Set ${nomChamp(c, e.field)} to “${e.value || '…'}”` };
    case 'give_course': return { titre: `Give access to ${nomCours(c, e.course_id)}` };
    case 'notify_team': return { titre: 'Notify the team', detail: [e.to, e.subject].filter(Boolean).join(' · ') || undefined };
    case 'call_url': return { titre: 'Call a URL', detail: e.url || undefined };
    case 'start_automation': return { titre: `Start ${nomAutomatisation(c, e.automation_id)}` };
    case 'exit': return { titre: 'Exit' };
    case 'wait': return phraseAttente(e, c, etapes);
    case 'if': {
      const cs = e.conditions.map((x) => phraseCondition(x, c, etapes));
      return { titre: cs.length ? `${[cs[0], ...cs.slice(1).map(enMinuscule)].join(e.match === 'any' ? ' or ' : ' and ')}?` : 'If / else' };
    }
    case 'goal': return { titre: `Goal: ${e.events.length ? e.events.map((x, i) => (i ? enMinuscule(phraseEvenement(x, c, etapes)) : phraseEvenement(x, c, etapes))).join(' or ') : '…'}`, detail: e.otherwise === 'wait' ? 'Not reached: wait here' : e.otherwise === 'exit' ? 'Not reached: exit' : 'Not reached: continue' };
  }
}

function phraseAttente(e: EtapeDe<'wait'>, c: Choix, etapes: Etape[]): { titre: string; detail?: string } {
  switch (e.mode) {
    case 'duration': return { titre: `Wait ${duree(e.amount, e.unit)}` };
    case 'date': return { titre: `Wait until ${dateLocale(e.at)}` };
    case 'weekday': {
      const jours = e.days.length === 7 ? 'the next day' : e.days.length === 1 ? JOURS[e.days[0]] : e.days.map((d) => JOURS_COURTS[d]).join(', ') || '…';
      return { titre: `Wait until ${jours} at ${heure(e.time)}` };
    }
    case 'event': return { titre: `Wait until: ${e.event ? enMinuscule(phraseEvenement(e.event, c, etapes)) : '…'}`, detail: `For ${duree(e.amount, e.unit)} at most, then ${e.on_timeout === 'exit' ? 'exit' : 'continue'}` };
  }
}

const STATUTS_ETAPE: Record<string, string> = { done: 'Done', skipped: 'Skipped', failed: 'Failed', started: 'In progress', waiting: 'Waiting', retrying: 'Trying again' };
/** Où en est une étape dans le parcours d'une personne. Une étape faite qui a une réponse (« Yes ») la donne telle quelle. */
export const phraseStatut = (statut: string, detail: string | null): string => (!detail ? STATUTS_ETAPE[statut] ?? statut : statut === 'done' ? detail : `${STATUTS_ETAPE[statut] ?? statut}: ${detail}`);
