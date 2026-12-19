// Ce qu'il reste à corriger avant d'activer : un e-mail sans objet, un tag supprimé, une date passée. L'éditeur le montre
// sur chaque carte, le serveur le revérifie au moment d'activer.
import { aplatir, enAmont } from './arbre';
import { CHAMPS_DE_BASE, CHAMPS_MODIFIABLES, type Choix, type Condition, type Declencheur, type Etape } from './modele';
import { lireAdresse } from '../webhooks/adresse';
import { versUtc } from './heures';

/** etape : l'étape en cause, ou null pour les déclencheurs. */
export interface Probleme { etape: string | null; message: string }

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z0-9-]{2,}$/i;
export const adressesEquipe = (v: string): string[] => [...new Set(v.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean))];

export function problemes(a: { id: string; triggers: Declencheur[]; steps: Etape[] }, c: Choix, tz: string, maintenant = new Date()): Probleme[] {
  const liste: Probleme[] = [];
  const toutes = aplatir(a.steps);
  const existe = (l: { id: string }[], id: string | null | undefined) => Boolean(id) && l.some((x) => x.id === id);
  // « Choose a tag. » tant que rien n'est choisi, « This tag was deleted. » ensuite.
  const choisi = (l: { id: string }[], id: string | null | undefined, quoi: string): string | null =>
    !id ? `Choose ${/^[aeiou]/.test(quoi) ? 'an' : 'a'} ${quoi}.` : existe(l, id) ? null : `This ${quoi} was deleted. Choose another one.`;

  const email = (id: string | null | undefined, depuis: string): string | null => {
    if (!id) return null;
    const vise = toutes.find((x) => x.id === id);
    if (vise?.type !== 'send_email') return 'The email it looks at was removed. Choose another one.';
    return enAmont(a.steps, id, depuis) ? null : 'The email it looks at comes later. Choose one sent before this step.';
  };
  const filtre = (d: Declencheur, etape: string | null): string | null => {
    const f = d.filter;
    const disparu = (l: { id: string }[], id: string | undefined, quoi: string) => (id && !existe(l, id) ? `This ${quoi} was deleted. Choose another one.` : null);
    return disparu(c.tags, f.tag_id, 'tag') ?? disparu(c.offres, f.offer_id, 'offer') ?? disparu(c.cours, f.course_id, 'course') ?? disparu(c.lecons, f.lesson_id, 'lesson')
      ?? disparu(c.sequences, f.sequence_id, 'sequence') ?? disparu(c.tunnels, f.funnel_id, 'funnel') ?? disparu(c.pages, f.step_id, 'page')
      ?? (f.field && !champ(f.field) ? 'This field was deleted. Choose another one.' : null) ?? (etape ? email(f.email_step, etape) : null);
  };
  const champ = (k: string) => CHAMPS_DE_BASE.some((x) => x.key === k) || c.champs.some((x) => x.key === k);
  const condition = (x: Condition, etape: string): string | null => {
    switch (x.type) {
      case 'tag': return choisi(c.tags, x.tag_id, 'tag');
      case 'field': return !x.field ? 'Choose a field.' : !champ(x.field) ? 'This field was deleted. Choose another one.' : x.op !== 'set' && !x.value ? 'Enter the value to compare.' : null;
      case 'bought': return x.any ? null : choisi(c.offres, x.offer_id, 'offer');
      case 'opened': case 'clicked': return email(x.email_step, etape);
      default: return null;
    }
  };

  if (!a.triggers.length) liste.push({ etape: null, message: 'Add a trigger.' });
  for (const d of a.triggers) { const m = filtre(d, null); if (m) liste.push({ etape: null, message: m }); }
  if (!toutes.length) liste.push({ etape: null, message: 'Add a step.' });

  for (const e of toutes) {
    const dire = (m: string | null | false) => { if (m) liste.push({ etape: e.id, message: m }); };
    switch (e.type) {
      case 'send_email': dire(!e.subject && 'Add a subject.'); dire(!e.body_md.trim() && 'Write the message.'); break;
      case 'send_sms': dire(!e.body.trim() && 'Write the SMS.'); break;
      case 'add_tag': case 'remove_tag': dire(choisi(c.tags, e.tag_id, 'tag')); break;
      case 'enroll_sequence': case 'leave_sequence': dire(choisi(c.sequences, e.sequence_id, 'sequence')); break;
      case 'set_field': {
        if (!e.field) { dire('Choose a field.'); break; }
        const ch = c.champs.find((x) => x.key === e.field);
        if (!ch && !CHAMPS_MODIFIABLES.includes(e.field)) { dire('This field was deleted. Choose another one.'); break; }
        if (ch && e.value) {
          if (ch.type === 'number') dire(!Number.isFinite(Number(e.value.replace(',', '.'))) && 'Enter a number.');
          if (ch.type === 'date') dire(!/^\d{4}-\d{2}-\d{2}$/.test(e.value) && 'Choose a date.');
          if (ch.type === 'select') dire(!ch.options.includes(e.value) && 'Choose one of the options.');
        }
        break;
      }
      case 'give_course': dire(choisi(c.cours, e.course_id, 'course')); break;
      case 'notify_team': {
        const a2 = adressesEquipe(e.to);
        dire(!a2.length ? 'Enter the address to notify.' : a2.length > 5 ? 'Enter 5 addresses at most.' : !a2.every((x) => EMAIL.test(x)) && 'One of the addresses is not valid.');
        dire(!e.subject && 'Add a subject.');
        break;
      }
      case 'call_url': { const r = lireAdresse(e.url); dire('erreur' in r && r.erreur); break; }
      case 'start_automation': dire(e.automation_id === a.id ? 'An automation can’t start itself.' : choisi(c.automatisations, e.automation_id, 'automation')); break;
      case 'wait':
        if (e.mode === 'date') dire(!e.at ? 'Choose a date.' : versUtc(e.at, tz) <= maintenant && 'This date has passed.');
        if (e.mode === 'weekday') dire(!e.days.length && 'Choose at least one day.');
        if (e.mode === 'event') dire(!e.event ? 'Choose what to wait for.' : filtre(e.event, e.id));
        break;
      case 'if':
        dire(!e.conditions.length && 'Add a condition.');
        for (const x of e.conditions) dire(condition(x, e.id));
        break;
      case 'goal':
        dire(!e.events.length && 'Choose what reaches the goal.');
        for (const x of e.events) dire(filtre(x, e.id));
        break;
      case 'exit': break;
    }
  }
  // Un réglage du studio qui manque se dit une fois, sur la première étape concernée.
  for (const [type, m] of [['send_email', c.manque.email], ['send_sms', c.manque.sms]] as const) {
    const premiere = m ? toutes.find((e) => e.type === type) : undefined;
    if (m && premiere) liste.push({ etape: premiere.id, message: m });
  }
  return liste;
}
