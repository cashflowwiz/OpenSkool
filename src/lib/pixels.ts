// Les pixels de mesure posés sur tout le site (page de vente, remerciement, espace membre), réglés dans
// l'onglet Pixels de l'admin. Ce sont des identifiants publics, pas des
// secrets : ils vivent en clair dans la table meta. Chacun est vérifié par un motif strict avant d'être
// écrit, car il entre tel quel dans un script de la page.
import 'server-only';
import { q } from './db';

export type NomPixel = 'ga' | 'gads' | 'meta' | 'tiktok';
export type Pixels = Record<NomPixel, string | null>;

export const PIXELS: { nom: NomPixel; label: string; motif: RegExp; exemple: string }[] = [
  { nom: 'ga', label: 'Google Analytics', motif: /^G-[A-Z0-9]{6,14}$/, exemple: 'G-XXXXXXXXXX' },
  { nom: 'gads', label: 'Google Ads', motif: /^AW-\d{6,14}$/, exemple: 'AW-123456789' },
  { nom: 'meta', label: 'Meta Pixel', motif: /^\d{10,20}$/, exemple: '123456789012345' },
  { nom: 'tiktok', label: 'TikTok Pixel', motif: /^[A-Z0-9]{15,25}$/, exemple: 'C1ABCDEFGHIJKLMN2OPQ' },
];

export async function lirePixels(): Promise<Pixels> {
  const p: Pixels = { ga: null, gads: null, meta: null, tiktok: null };
  const lignes = await q<{ cle: string; valeur: string }>(`select cle, valeur from meta where cle like 'pixel_%'`);
  for (const l of lignes) {
    const nom = l.cle.slice(6) as NomPixel;
    const def = PIXELS.find((x) => x.nom === nom);
    if (!def) continue;
    p[nom] = def.motif.test(l.valeur) ? l.valeur : null;
  }
  return p;
}

// Une valeur vide efface le pixel.
export async function ecrirePixel(nom: NomPixel, valeur: string): Promise<void> {
  await q(`insert into meta (cle, valeur) values ($1, $2) on conflict (cle) do update set valeur = excluded.valeur`, [`pixel_${nom}`, valeur]);
}
