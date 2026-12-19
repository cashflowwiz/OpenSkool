// Les dates d'un fuseau horaire, sans bibliothèque : lire l'heure d'un endroit, et retrouver l'instant qui correspond à
// une heure locale, changements d'heure compris.

export interface Local { a: number; m: number; j: number; h: number; mn: number; s: number; jour: number }
export interface Jour { a: number; m: number; j: number }

const formats = new Map<string, Intl.DateTimeFormat>();
function format(tz: string): Intl.DateTimeFormat {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formats.set(tz, f);
  }
  return f;
}

export function enLocal(d: Date, tz: string): Local {
  const p: Record<string, number> = {};
  for (const x of format(tz).formatToParts(d)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return { a: p.year, m: p.month, j: p.day, h: p.hour, mn: p.minute, s: p.second, jour: jourSemaine({ a: p.year, m: p.month, j: p.day }) };
}

// 0 = dimanche.
export const jourSemaine = (x: Jour): number => new Date(Date.UTC(x.a, x.m - 1, x.j)).getUTCDay();

export function plusJours(x: Jour, n: number): Jour {
  const d = new Date(Date.UTC(x.a, x.m - 1, x.j + n));
  return { a: d.getUTCFullYear(), m: d.getUTCMonth() + 1, j: d.getUTCDate() };
}

function decalage(ms: number, tz: string): number {
  const l = enLocal(new Date(ms), tz);
  return Date.UTC(l.a, l.m - 1, l.j, l.h, l.mn, l.s) - Math.floor(ms / 1000) * 1000;
}

// L'instant d'une heure locale. Une heure qui existe deux fois (passage à l'heure d'hiver) donne la première ; une heure
// qui n'existe pas (passage à l'heure d'été) est repoussée d'autant : 2 h 30 devient 3 h 30.
export function versUtc(x: Jour, h: number, mn: number, tz: string, s = 0): Date {
  const mur = Date.UTC(x.a, x.m - 1, x.j, h, mn, s);
  const avant = mur - decalage(mur - 86400e3, tz);
  const apres = mur - decalage(mur + 86400e3, tz);
  const juste = [avant, apres].filter((t) => t + decalage(t, tz) === mur);
  return new Date(juste.length ? Math.min(...juste) : avant);
}

export const lireHeure = (v: string): [number, number] => { const [h, m] = v.split(':').map(Number); return [h, m]; };
export const estHeure = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

// La valeur d'un champ <input type="datetime-local">, lue dans le fuseau donné.
export function lireDateLocale(v: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(v);
  if (!m) return null;
  const [a, mo, j, h, mn] = m.slice(1).map(Number);
  const c = new Date(Date.UTC(a, mo - 1, j));
  if (c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== j || h > 23 || mn > 59) return null;
  return versUtc({ a, m: mo, j }, h, mn, tz);
}

const deux = (n: number) => String(n).padStart(2, '0');
export function ecrireDateLocale(d: Date, tz: string): string {
  const l = enLocal(d, tz);
  return `${l.a}-${deux(l.m)}-${deux(l.j)}T${deux(l.h)}:${deux(l.mn)}`;
}
