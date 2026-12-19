// Les règles d'une séquence, sans base de données : quelle étape vient ensuite pour un contact, et quand.
import { enLocal, lireHeure, plusJours, jourSemaine, versUtc, type Jour } from './fuseaux';

export interface RegleEnvoi { delay_minutes: number; send_time: string | null; days: number[] }
export interface Etape extends RegleEnvoi {
  id: string; position: number; channel: 'email' | 'sms'; subject: string; preview: string; body_md: string; active: boolean; created_at: string | Date;
}

const JOUR_MIN = 1440;
export const TOUS_LES_JOURS = [0, 1, 2, 3, 4, 5, 6];

// Quand part une étape : le délai compte depuis `base` (le message précédent, ou l'inscription), puis l'envoi attend
// l'heure et les jours permis, dans le fuseau du site.
// Un délai en jours entiers compte en jours du calendrier : « 1 jour, à 9 h » part le lendemain à 9 h, même si le message
// précédent est parti à 9 h et quelques secondes ; et il garde la même heure au changement d'heure.
// Jamais avant `maintenant` : une date déjà passée va au premier créneau qui vient.
export function creneau(base: Date, r: RegleEnvoi, tz: string, maintenant: Date = base): Date {
  const jours = r.days.length ? r.days : TOUS_LES_JOURS;
  const n = r.delay_minutes >= JOUR_MIN && r.delay_minutes % JOUR_MIN === 0 ? r.delay_minutes / JOUR_MIN : 0;
  const l = enLocal(base, tz);
  const vise = n ? versUtc(plusJours(l, n), l.h, l.mn, tz, l.s) : new Date(base.getTime() + r.delay_minutes * 60e3);

  if (!r.send_time) {
    const t = new Date(Math.max(vise.getTime(), maintenant.getTime()));
    const o = enLocal(t, tz);
    if (jours.includes(o.jour)) return t;
    for (let k = 1; k <= 7; k++) {
      const d = plusJours(o, k);
      if (jours.includes(jourSemaine(d))) return versUtc(d, o.h, o.mn, tz, o.s);
    }
    return t;
  }

  const [h, mn] = lireHeure(r.send_time);
  const plancher = n ? maintenant.getTime() : Math.max(vise.getTime(), maintenant.getTime());
  let depart: Jour = n ? plusJours(l, n) : enLocal(vise, tz);
  // Une date visée loin dans le passé : repartir d'aujourd'hui.
  if (versUtc(depart, 23, 59, tz).getTime() < maintenant.getTime()) depart = enLocal(maintenant, tz);
  for (let k = 0; k <= 8; k++) {
    const d = plusJours(depart, k);
    if (!jours.includes(jourSemaine(d))) continue;
    const t = versUtc(d, h, mn, tz);
    if (t.getTime() >= plancher) return t;
  }
  return new Date(plancher);
}

type Rang = Pick<Etape, 'id' | 'position' | 'active' | 'created_at'>;
const ranger = <T extends Rang>(etapes: T[]): T[] => [...etapes].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));

// L'étape suivante d'un contact : la première étape allumée, dans l'ordre actuel, qu'il n'a pas déjà passée. Une étape
// glissée avant le point où il en est ne revient pas en arrière pour lui, sauf si elle existait déjà à son inscription
// (elle n'a fait que changer de place).
export function prochaineEtape<T extends Rang>(etapes: T[], faites: string[], inscritLe: Date): T | null {
  const ordre = ranger(etapes);
  const point = ordre.reduce((m, e, i) => (faites.includes(e.id) ? i : m), -1);
  return ordre.find((e, i) => e.active && !faites.includes(e.id) && (i > point || new Date(e.created_at).getTime() <= inscritLe.getTime())) ?? null;
}

// Ce qu'un contact a passé une fois l'étape traitée : elle, et tout ce qui la précède (étapes coupées comprises).
export function etapesPassees(etapes: Rang[], faites: string[], traitee: string): string[] {
  const ordre = ranger(etapes);
  const i = ordre.findIndex((e) => e.id === traitee);
  return [...new Set([...faites, ...ordre.slice(0, Math.max(i, 0)).map((e) => e.id), traitee])];
}

const JOURS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function direDelai(min: number): string {
  if (min === 0) return 'Immediately';
  const [n, u] = min % JOUR_MIN === 0 ? [min / JOUR_MIN, 'day'] : min % 60 === 0 ? [min / 60, 'hour'] : [min, 'minute'];
  return `${n} ${u}${n > 1 ? 's' : ''}`;
}
export function direJours(jours: number[]): string {
  const s = [...new Set(jours)].sort();
  if (!s.length || s.length === 7) return '';
  if (s.join() === '1,2,3,4,5') return 'Monday to Friday';
  if (s.join() === '1,2,3,4,5,6') return 'Monday to Saturday';
  return [...s.filter((x) => x), ...s.filter((x) => !x)].map((x) => JOURS[x]).join(', ');
}
// « 3 days after the previous message, at 09:00, Monday to Friday »
export function direRegle(r: RegleEnvoi, premiere: boolean): string {
  const apres = premiere ? 'joining' : 'the previous message';
  const d = r.delay_minutes === 0 ? `Right after ${apres}` : `${direDelai(r.delay_minutes)} after ${apres}`;
  return [d, r.send_time ? `at ${r.send_time}` : '', direJours(r.days)].filter(Boolean).join(', ');
}
