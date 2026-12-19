// L'affichage des dates et des montants, en français, dans le fuseau de TIMEZONE (src/lib/config.ts).
import { fuseau, deviseParDefaut } from './config';
import { enLettresSimples } from './lettres';

const TZ = fuseau();

export function dateCourte(d: Date | string | null | undefined): string {
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d));
}

export function dateHeure(d: Date | string | null | undefined): string {
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(d));
}

export function ilYa(d: Date | string): string {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return dateCourte(d);
}

export function euros(montant: number, devise = deviseParDefaut(), decimales = 0): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: devise || deviseParDefaut(), maximumFractionDigits: decimales, minimumFractionDigits: decimales }).format(montant);
}

export function pourcent(x: number): string {
  return new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(x);
}

export function slugifier(s: string): string {
  return enLettresSimples(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled';
}

export function initiales(nom: string | null, email: string): string {
  const base = (nom?.trim() || email.split('@')[0]).split(/[\s._-]+/).filter(Boolean);
  return ((base[0]?.[0] ?? '?') + (base[1]?.[0] ?? '')).toUpperCase();
}
