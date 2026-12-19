// Les heures où un SMS de marketing peut partir, chez la personne qui le reçoit : une règle par pays, et une règle
// générale pour tous les autres. Un pays sans règle suit la règle générale, à son heure à lui ; un numéro dont on ignore
// le pays la suit à l'heure du site.
// Deux pays ont une règle de départ : la France (8 h à 21 h 30, jamais le dimanche ni un jour férié) et les États-Unis
// (8 h à 21 h). Tout se règle dans SMS › Settings › Sending hours.
import { enLocal, estHeure, lireHeure, plusJours, versUtc, type Jour } from '../messages/fuseaux';
import { lieuDe } from './pays';

export interface RegleHeures { jours: number[]; debut: string; fin: string; /** Jamais les jours fériés (France). */ feries?: boolean }
export interface Heures { generale: RegleHeures; pays: Record<string, RegleHeures> }

export const HEURES_DEFAUT: Heures = {
  generale: { jours: [1, 2, 3, 4, 5, 6], debut: '09:00', fin: '20:00' },
  pays: {
    FR: { jours: [1, 2, 3, 4, 5, 6], debut: '08:00', fin: '21:30', feries: true },
    US: { jours: [0, 1, 2, 3, 4, 5, 6], debut: '08:00', fin: '21:00' },
  },
};
// Les pays dont on connaît les jours fériés.
export const PAYS_FERIES = ['FR'];

function paques(a: number): Jour {
  const x = a % 19, b = Math.floor(a / 100), c = a % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * x + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((x + 11 * h + 22 * l) / 451);
  const t = h + l - 7 * m + 114;
  return { a, m: Math.floor(t / 31), j: (t % 31) + 1 };
}
export function ferieFrancais(d: Jour): boolean {
  const cle = (x: Jour) => `${x.m}-${x.j}`;
  if (['1-1', '5-1', '5-8', '7-14', '8-15', '11-1', '11-11', '12-25'].includes(cle(d))) return true;
  const p = paques(d.a);
  return [1, 39, 50].some((n) => cle(plusJours(p, n)) === cle(d));
}

export function regleValide(r: RegleHeures): boolean {
  return estHeure(r.debut) && estHeure(r.fin) && r.debut < r.fin && r.jours.length > 0 && r.jours.every((j) => Number.isInteger(j) && j >= 0 && j <= 6);
}

function permis(t: Date, r: RegleHeures, zones: string[]): boolean {
  return zones.every((z) => {
    const l = enLocal(t, z), min = l.h * 60 + l.mn;
    const [dh, dm] = lireHeure(r.debut), [fh, fm] = lireHeure(r.fin);
    return r.jours.includes(l.jour) && min >= dh * 60 + dm && min < fh * 60 + fm && !(r.feries && ferieFrancais(l));
  });
}

// Le premier instant permis à partir de `t`. Les zones d'un grand pays doivent toutes l'être ; si leurs heures ne se
// croisent jamais, la première fait foi.
export function prochaineOuverture(t: Date, r: RegleHeures, zones: string[]): Date {
  if (permis(t, r, zones)) return t;
  const [h, mn] = lireHeure(r.debut);
  const departs = zones.flatMap((z) => { const l = enLocal(t, z); return Array.from({ length: 16 }, (_, k) => versUtc(plusJours(l, k), h, mn, z).getTime()); });
  const bon = departs.filter((x) => x > t.getTime()).sort((a, b) => a - b).find((x) => permis(new Date(x), r, zones));
  if (bon !== undefined) return new Date(bon);
  return zones.length > 1 ? prochaineOuverture(t, r, zones.slice(0, 1)) : new Date(t.getTime() + 86400e3);
}

export function ouverturePour(telephone: string, h: Heures, fuseauDuSite: string, t: Date = new Date()): Date {
  const l = lieuDe(telephone);
  const regle = l.pays && Object.prototype.hasOwnProperty.call(h.pays, l.pays) ? h.pays[l.pays] : h.generale;
  return prochaineOuverture(t, regle, l.zones.length ? l.zones : [fuseauDuSite]);
}
