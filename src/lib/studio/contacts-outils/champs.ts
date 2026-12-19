// Les champs personnalisés des contacts (Settings › Custom fields) : leur définition, et la lecture d'une valeur saisie.
import 'server-only';
import { q } from '../../db';

export interface Champ { key: string; label: string; type: 'text' | 'number' | 'date' | 'select' | 'checkbox'; options: string[]; position: number }

export async function champsPersonnalises(): Promise<Champ[]> {
  return q<Champ>(`select key, label, type, options, position from contact_fields order by position, label`);
}

// Une valeur reçue d'un formulaire, ramenée au type du champ. undefined : la valeur ne convient pas.
export function lireValeur(c: Champ, v: unknown): string | number | boolean | null | undefined {
  if (c.type === 'checkbox') return v === 'on' || v === 'true' || v === '1' || v === true;
  const s = typeof v === 'string' ? v.trim().slice(0, 500) : '';
  if (!s) return null;
  if (c.type === 'number') { const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : undefined; }
  if (c.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : undefined;
  if (c.type === 'select') return c.options.includes(s) ? s : undefined;
  return s;
}

export function afficherValeur(c: Champ, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (c.type === 'checkbox') return v ? 'Yes' : 'No';
  return String(v);
}
