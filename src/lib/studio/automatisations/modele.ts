// Ce qu'est une automatisation : ses déclencheurs, ses étapes, et la lecture stricte de ce que l'éditeur envoie.
// Sans import serveur : l'éditeur (navigateur), le moteur et les essais lisent les mêmes définitions.
import type { TypeEvenement } from '../evenements';

// ── Les événements qu'on peut écouter ───────────────────────────────────────────────────────────────────────
export const FAMILLES = ['Contacts', 'Forms', 'Sales', 'Emails', 'SMS', 'Courses'] as const;
export type Famille = (typeof FAMILLES)[number];

/** Les filtres possibles. email_step ne sert que dans une attente ou un objectif : il vise un e-mail du même fil. */
export const FILTRES = ['tag_id', 'field', 'funnel_id', 'step_id', 'offer_id', 'kind', 'url', 'text', 'sequence_id', 'course_id', 'lesson_id', 'email_step'] as const;
export type CleFiltre = (typeof FILTRES)[number];
export type Filtre = Partial<Record<CleFiltre, string>>;

// automation.entered et note.added n'y sont pas : l'un ne ferait que des boucles, l'autre est un mot de l'équipe.
export const DECLENCHEURS = {
  'contact.created': { famille: 'Contacts', label: 'Contact created', filtres: [] },
  'contact.updated': { famille: 'Contacts', label: 'Contact field changed', filtres: ['field'] },
  'tag.added': { famille: 'Contacts', label: 'Tag added', filtres: ['tag_id'] },
  'tag.removed': { famille: 'Contacts', label: 'Tag removed', filtres: ['tag_id'] },
  'affiliate.joined': { famille: 'Contacts', label: 'Became an affiliate', filtres: [] },
  'form.submitted': { famille: 'Forms', label: 'Form submitted', filtres: ['funnel_id', 'step_id'] },
  'page.visited': { famille: 'Forms', label: 'Page visited', filtres: ['funnel_id', 'step_id'] },
  'sale.paid': { famille: 'Sales', label: 'Order paid', filtres: ['offer_id', 'funnel_id'] },
  'offer.purchased': { famille: 'Sales', label: 'Offer purchased', filtres: ['offer_id'] },
  'upsell.accepted': { famille: 'Sales', label: 'Upsell accepted', filtres: ['offer_id'] },
  'upsell.declined': { famille: 'Sales', label: 'Upsell declined', filtres: ['offer_id'] },
  'charge.succeeded': { famille: 'Sales', label: 'Payment succeeded', filtres: ['offer_id'] },
  'charge.failed': { famille: 'Sales', label: 'Payment failed', filtres: ['offer_id'] },
  'charge.refunded': { famille: 'Sales', label: 'Payment refunded', filtres: ['offer_id'] },
  'subscription.started': { famille: 'Sales', label: 'Subscription started', filtres: ['offer_id'] },
  'subscription.renewed': { famille: 'Sales', label: 'Subscription renewed', filtres: ['offer_id'] },
  'subscription.past_due': { famille: 'Sales', label: 'Subscription payment failed', filtres: ['offer_id'] },
  'subscription.canceled': { famille: 'Sales', label: 'Subscription canceled', filtres: ['offer_id'] },
  'email.opened': { famille: 'Emails', label: 'Email opened', filtres: ['kind', 'email_step'] },
  'email.clicked': { famille: 'Emails', label: 'Link clicked', filtres: ['url', 'kind', 'email_step'] },
  'email.confirmed': { famille: 'Emails', label: 'Email address confirmed', filtres: [] },
  'email.unsubscribed': { famille: 'Emails', label: 'Unsubscribed', filtres: [] },
  'email.bounced': { famille: 'Emails', label: 'Email bounced', filtres: [] },
  'sequence.enrolled': { famille: 'Emails', label: 'Added to a sequence', filtres: ['sequence_id'] },
  'sequence.completed': { famille: 'Emails', label: 'Finished a sequence', filtres: ['sequence_id'] },
  'sms.received': { famille: 'SMS', label: 'SMS received', filtres: ['text'] },
  'sms.opted_in': { famille: 'SMS', label: 'Agreed to receive SMS', filtres: [] },
  'sms.opted_out': { famille: 'SMS', label: 'Stopped SMS', filtres: [] },
  'course.access_granted': { famille: 'Courses', label: 'Got access to a course', filtres: ['course_id'] },
  'course.access_revoked': { famille: 'Courses', label: 'Lost access to a course', filtres: ['course_id'] },
  'lesson.completed': { famille: 'Courses', label: 'Lesson completed', filtres: ['course_id', 'lesson_id'] },
} as const satisfies Partial<Record<TypeEvenement, { famille: Famille; label: string; filtres: readonly CleFiltre[] }>>;

export type TypeDeclencheur = keyof typeof DECLENCHEURS;
export interface Declencheur { type: TypeDeclencheur; filter: Filtre }

export const estDeclencheur = (t: unknown): t is TypeDeclencheur => typeof t === 'string' && Object.prototype.hasOwnProperty.call(DECLENCHEURS, t);
export const filtresDe = (t: TypeDeclencheur): readonly CleFiltre[] => DECLENCHEURS[t].filtres;

// ── Les étapes ──────────────────────────────────────────────────────────────────────────────────────────────
export const UNITES = ['minutes', 'hours', 'days', 'weeks'] as const;
export type Unite = (typeof UNITES)[number];
export const MINUTES: Record<Unite, number> = { minutes: 1, hours: 60, days: 1440, weeks: 10080 };
/** Une attente ne dépasse pas un an. */
export const ATTENTE_MAX_MIN = 366 * 1440;

export interface Duree { amount: number; unit: Unite }

export type Condition =
  | { type: 'tag'; not: boolean; tag_id: string | null }
  | { type: 'field'; not: boolean; field: string; op: 'equals' | 'contains' | 'set'; value: string }
  | { type: 'bought'; not: boolean; offer_id: string | null; any: boolean }
  | { type: 'email_status'; not: boolean; value: 'active' | 'unconfirmed' | 'unsubscribed' | 'bounced' | 'complained' }
  | { type: 'sms_status'; not: boolean; value: 'none' | 'opted_in' | 'opted_out' }
  /** email_step : un e-mail précis du fil, ou null pour n'importe lequel. */
  | { type: 'opened' | 'clicked'; not: boolean; email_step: string | null };

export type Etape =
  | { id: string; type: 'send_email'; subject: string; preview: string; body_md: string }
  | { id: string; type: 'send_sms'; body: string }
  | { id: string; type: 'add_tag' | 'remove_tag'; tag_id: string | null }
  | { id: string; type: 'enroll_sequence' | 'leave_sequence'; sequence_id: string | null }
  | { id: string; type: 'set_field'; field: string; value: string }
  | { id: string; type: 'give_course'; course_id: string | null; welcome: boolean }
  | { id: string; type: 'notify_team'; to: string; subject: string; body: string }
  | { id: string; type: 'call_url'; url: string }
  | { id: string; type: 'start_automation'; automation_id: string | null }
  | { id: string; type: 'exit' }
  | { id: string; type: 'wait'; mode: 'duration'; amount: number; unit: Unite }
  | { id: string; type: 'wait'; mode: 'date'; at: string }
  | { id: string; type: 'wait'; mode: 'weekday'; days: number[]; time: string }
  | { id: string; type: 'wait'; mode: 'event'; event: Declencheur | null; amount: number; unit: Unite; on_timeout: 'continue' | 'exit' }
  | { id: string; type: 'if'; match: 'all' | 'any'; conditions: Condition[]; yes: Etape[]; no: Etape[] }
  | { id: string; type: 'goal'; events: Declencheur[]; otherwise: 'continue' | 'wait' | 'exit' };

export type TypeEtape = Etape['type'];
export type EtapeDe<T extends TypeEtape> = Extract<Etape, { type: T }>;

export const TYPES_ETAPE: { groupe: string; types: { type: TypeEtape; label: string }[] }[] = [
  { groupe: 'Messages', types: [{ type: 'send_email', label: 'Send an email' }, { type: 'send_sms', label: 'Send an SMS' }, { type: 'notify_team', label: 'Notify the team' }] },
  { groupe: 'Flow', types: [{ type: 'wait', label: 'Wait' }, { type: 'if', label: 'If / else' }, { type: 'goal', label: 'Goal' }, { type: 'start_automation', label: 'Start another automation' }, { type: 'exit', label: 'Exit' }] },
  { groupe: 'Contact', types: [{ type: 'add_tag', label: 'Add a tag' }, { type: 'remove_tag', label: 'Remove a tag' }, { type: 'set_field', label: 'Fill in a field' }] },
  { groupe: 'Access', types: [{ type: 'enroll_sequence', label: 'Add to a sequence' }, { type: 'leave_sequence', label: 'Remove from a sequence' }, { type: 'give_course', label: 'Give access to a course' }] },
  { groupe: 'Other tools', types: [{ type: 'call_url', label: 'Call a URL' }] },
];

// ── Les bornes ──────────────────────────────────────────────────────────────────────────────────────────────
export const LIMITES = { declencheurs: 10, etapes: 100, profondeur: 5, conditions: 10, sujet: 200, corps: 50_000, sms: 1600, texte: 500, poids: 1_000_000 } as const;

export class ErreurSaisie extends Error {}

type Objet = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_ETAPE = /^[a-z0-9]{6,24}$/;
export const estUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const objet = (v: unknown): Objet => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ErreurSaisie('This step cannot be read.');
  return v as Objet;
};
const texte = (v: unknown, max: number, nom: string): string => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new ErreurSaisie(`${nom} must be text.`);
  if (v.length > max) throw new ErreurSaisie(`${nom} is too long (${max} characters at most).`);
  return v.replace(/\u0000/g, '');
};
const ligne = (v: unknown, max: number, nom: string): string => texte(v, max, nom).replace(/[\r\n]+/g, ' ').trim();
const ref = (v: unknown): string | null => {
  if (v === undefined || v === null || v === '') return null;
  if (!estUuid(v)) throw new ErreurSaisie('This choice is not valid.');
  return v.toLowerCase();
};
const parmi = <T extends string>(v: unknown, liste: readonly T[], defaut: T): T => {
  if (v === undefined || v === null || v === '') return defaut;
  if (typeof v !== 'string' || !liste.includes(v as T)) throw new ErreurSaisie('This choice is not valid.');
  return v as T;
};
const entier = (v: unknown, min: number, max: number, nom: string): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new ErreurSaisie(`${nom} must be a whole number between ${min} and ${max}.`);
  return v;
};
const cleChamp = (v: unknown): string => {
  const s = texte(v, 40, 'The field');
  if (s && !/^[a-z][a-z0-9_]{0,39}$/.test(s)) throw new ErreurSaisie('This field is not valid.');
  return s;
};
const idEtape = (v: unknown): string => {
  if (typeof v !== 'string' || !ID_ETAPE.test(v)) throw new ErreurSaisie('This step cannot be read.');
  return v;
};

function lireDuree(o: Objet): Duree {
  const unit = parmi(o.unit, UNITES, 'days');
  const amount = entier(o.amount, 1, 100_000, 'The wait');
  if (amount * MINUTES[unit] > ATTENTE_MAX_MIN) throw new ErreurSaisie('A wait lasts one year at most.');
  return { amount, unit };
}

export function lireDeclencheur(v: unknown, dansLeFil = false): Declencheur {
  const o = objet(v);
  if (!estDeclencheur(o.type)) throw new ErreurSaisie('This trigger does not exist.');
  const brut = o.filter === undefined || o.filter === null ? {} : objet(o.filter);
  const filter: Filtre = {};
  for (const k of filtresDe(o.type)) {
    const x = brut[k];
    if (x === undefined || x === null || x === '') continue;
    if (k === 'url' || k === 'text') { const s = ligne(x, 300, 'The filter'); if (s) filter[k] = s; }
    else if (k === 'field') filter[k] = cleChamp(x);
    else if (k === 'kind') filter[k] = parmi(x, ['broadcast', 'sequence', 'automation'] as const, 'broadcast');
    else if (k === 'email_step') { if (dansLeFil) filter[k] = idEtape(x); }
    else { const r = ref(x); if (r) filter[k] = r; }
  }
  return { type: o.type, filter };
}

export function lireDeclencheurs(v: unknown): Declencheur[] {
  if (!Array.isArray(v)) throw new ErreurSaisie('The triggers cannot be read.');
  if (v.length > LIMITES.declencheurs) throw new ErreurSaisie(`An automation has ${LIMITES.declencheurs} triggers at most.`);
  return v.map((x) => lireDeclencheur(x));
}

function lireCondition(v: unknown): Condition {
  const o = objet(v);
  const not = o.not === true;
  switch (o.type) {
    case 'tag': return { type: 'tag', not, tag_id: ref(o.tag_id) };
    case 'field': return { type: 'field', not, field: cleChamp(o.field), op: parmi(o.op, ['equals', 'contains', 'set'] as const, 'equals'), value: ligne(o.value, LIMITES.texte, 'The value') };
    case 'bought': return { type: 'bought', not, offer_id: ref(o.offer_id), any: o.any === true };
    case 'email_status': return { type: 'email_status', not, value: parmi(o.value, ['active', 'unconfirmed', 'unsubscribed', 'bounced', 'complained'] as const, 'active') };
    case 'sms_status': return { type: 'sms_status', not, value: parmi(o.value, ['none', 'opted_in', 'opted_out'] as const, 'opted_in') };
    case 'opened': case 'clicked': return { type: o.type, not, email_step: o.email_step ? idEtape(o.email_step) : null };
    default: throw new ErreurSaisie('This condition does not exist.');
  }
}

// Lit tout l'arbre : types, tailles, identifiants uniques, nombre d'étapes et profondeur des branches. Un champ vide
// passe (un brouillon s'enregistre incomplet) ; ce qui manque est signalé par problemes.ts avant d'activer.
export function lireEtapes(v: unknown): Etape[] {
  const vus = new Set<string>();
  const lireListe = (liste: unknown, profondeur: number): Etape[] => {
    if (!Array.isArray(liste)) throw new ErreurSaisie('The steps cannot be read.');
    if (profondeur > LIMITES.profondeur) throw new ErreurSaisie(`Branches can be nested ${LIMITES.profondeur} levels deep at most.`);
    return liste.map((x) => lireUne(x, profondeur));
  };
  const lireUne = (x: unknown, profondeur: number): Etape => {
    const o = objet(x);
    const id = idEtape(o.id);
    if (vus.has(id)) throw new ErreurSaisie('Two steps share the same identifier.');
    vus.add(id);
    if (vus.size > LIMITES.etapes) throw new ErreurSaisie(`An automation has ${LIMITES.etapes} steps at most.`);
    switch (o.type) {
      case 'send_email': return { id, type: 'send_email', subject: ligne(o.subject, LIMITES.sujet, 'The subject'), preview: ligne(o.preview, LIMITES.sujet, 'The preview text'), body_md: texte(o.body_md, LIMITES.corps, 'The message') };
      case 'send_sms': return { id, type: 'send_sms', body: texte(o.body, LIMITES.sms, 'The SMS') };
      case 'add_tag': case 'remove_tag': return { id, type: o.type, tag_id: ref(o.tag_id) };
      case 'enroll_sequence': case 'leave_sequence': return { id, type: o.type, sequence_id: ref(o.sequence_id) };
      case 'set_field': return { id, type: 'set_field', field: cleChamp(o.field), value: ligne(o.value, LIMITES.texte, 'The value') };
      case 'give_course': return { id, type: 'give_course', course_id: ref(o.course_id), welcome: o.welcome === true };
      case 'notify_team': return { id, type: 'notify_team', to: ligne(o.to, LIMITES.texte, 'The address'), subject: ligne(o.subject, LIMITES.sujet, 'The subject'), body: texte(o.body, 5000, 'The message') };
      case 'call_url': return { id, type: 'call_url', url: ligne(o.url, 1000, 'The URL') };
      case 'start_automation': return { id, type: 'start_automation', automation_id: ref(o.automation_id) };
      case 'exit': return { id, type: 'exit' };
      case 'wait':
        switch (o.mode) {
          case 'duration': return { id, type: 'wait', mode: 'duration', ...lireDuree(o) };
          case 'date': {
            const at = texte(o.at, 16, 'The date');
            if (at && !(/^20\d\d-\d\d-\d\dT[0-2]\d:[0-5]\d$/.test(at) && !Number.isNaN(Date.parse(`${at}:00Z`)))) throw new ErreurSaisie('This date is not valid.');
            return { id, type: 'wait', mode: 'date', at };
          }
          case 'weekday': {
            const days = Array.isArray(o.days) ? [...new Set(o.days.map((d) => entier(d, 0, 6, 'The day')))].sort() : [];
            const time = texte(o.time, 5, 'The time') || '09:00';
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ErreurSaisie('This time is not valid.');
            return { id, type: 'wait', mode: 'weekday', days, time };
          }
          case 'event': return { id, type: 'wait', mode: 'event', event: o.event ? lireDeclencheur(o.event, true) : null, ...lireDuree(o), on_timeout: parmi(o.on_timeout, ['continue', 'exit'] as const, 'continue') };
          default: throw new ErreurSaisie('This wait does not exist.');
        }
      case 'if': {
        if (!Array.isArray(o.conditions) || o.conditions.length > LIMITES.conditions) throw new ErreurSaisie(`A step has ${LIMITES.conditions} conditions at most.`);
        return { id, type: 'if', match: parmi(o.match, ['all', 'any'] as const, 'all'), conditions: o.conditions.map(lireCondition), yes: lireListe(o.yes ?? [], profondeur + 1), no: lireListe(o.no ?? [], profondeur + 1) };
      }
      case 'goal': {
        if (!Array.isArray(o.events) || o.events.length > LIMITES.declencheurs) throw new ErreurSaisie('This goal cannot be read.');
        return { id, type: 'goal', events: o.events.map((e) => lireDeclencheur(e, true)), otherwise: parmi(o.otherwise, ['continue', 'wait', 'exit'] as const, 'continue') };
      }
      default: throw new ErreurSaisie('This step does not exist.');
    }
  };
  return lireListe(v, 0);
}

// ── Fabriquer ───────────────────────────────────────────────────────────────────────────────────────────────
// Un identifiant d'étape : tiré une fois à la création, gardé pour toujours, même déplacée.
export function nouvelId(): string {
  const o = crypto.getRandomValues(new Uint8Array(12));
  return [...o].map((n) => 'abcdefghijklmnopqrstuvwxyz0123456789'[n % 36]).join('');
}

export function etapeVide(type: TypeEtape): Etape {
  const id = nouvelId();
  switch (type) {
    case 'send_email': return { id, type, subject: '', preview: '', body_md: '' };
    case 'send_sms': return { id, type, body: '' };
    case 'add_tag': case 'remove_tag': return { id, type, tag_id: null };
    case 'enroll_sequence': case 'leave_sequence': return { id, type, sequence_id: null };
    case 'set_field': return { id, type, field: '', value: '' };
    case 'give_course': return { id, type, course_id: null, welcome: true };
    case 'notify_team': return { id, type, to: '', subject: '', body: '' };
    case 'call_url': return { id, type, url: '' };
    case 'start_automation': return { id, type, automation_id: null };
    case 'exit': return { id, type };
    case 'wait': return { id, type, mode: 'duration', amount: 1, unit: 'days' };
    case 'if': return { id, type, match: 'all', conditions: [{ type: 'tag', not: false, tag_id: null }], yes: [], no: [] };
    case 'goal': return { id, type, events: [{ type: 'offer.purchased', filter: {} }], otherwise: 'continue' };
  }
}

// ── Ce qu'on peut choisir dans l'éditeur ────────────────────────────────────────────────────────────────────
export interface Choix {
  tags: { id: string; name: string }[];
  champs: { key: string; label: string; type: string; options: string[] }[];
  offres: { id: string; name: string; archive: boolean }[];
  cours: { id: string; title: string }[];
  lecons: { id: string; title: string; course_id: string }[];
  sequences: { id: string; name: string }[];
  tunnels: { id: string; name: string }[];
  pages: { id: string; name: string; funnel_id: string }[];
  automatisations: { id: string; name: string }[];
  /** Ce qui manque au studio pour envoyer un e-mail ou un SMS, en une phrase ; null quand tout est prêt. */
  manque: { email: string | null; sms: string | null };
}

/** Les champs d'office d'un contact, avant les champs personnalisés. */
export const CHAMPS_DE_BASE = [{ key: 'first_name', label: 'First name' }, { key: 'last_name', label: 'Last name' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'source', label: 'Source' }] as const;
/** Ceux qu'une étape peut remplir. */
export const CHAMPS_MODIFIABLES = ['first_name', 'last_name'];
