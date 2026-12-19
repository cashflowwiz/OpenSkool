// La marque du formateur et ses pages publiques, réglées à l'installation puis dans l'admin (onglets Marque et
// Page de vente). Ce sont des réglages publics : ils vivent en clair dans la table meta, en JSON. Le logo, l'icône
// d'onglet et l'image de partage sont des fichiers de la table fichiers, servis par /api/marque/<logo|icone|partage>.
import 'server-only';
import { cache } from 'react';
import { q, one } from './db';

export interface Lien { nom: string; url: string }
export interface Marque {
  nom: string;
  /** Couleur d'accent des boutons (mode clair). Le noir est la valeur par défaut. */
  couleur: string;
  emailSupport: string | null;
  liens: Lien[];
  /** Une phrase qui présente l'espace (installation, connexion, invitations, et description par défaut pour Google). */
  description: string;
  /** Titre et description montrés par Google et dans les aperçus de liens ; vides : le nom et la description. */
  seoTitre: string;
  seoDescription: string;
  /** Laisser Google trouver la page publique (la page de vente). Le reste de l'espace n'est jamais indexé. */
  indexer: boolean;
  /** Version (date) de chaque fichier déposé, qui sert de version à son adresse ; null s'il n'y en a pas. */
  logo: string | null;
  icone: string | null;
  partage: string | null;
}

export type FichierMarque = 'logo' | 'icone' | 'partage';
export const FICHIERS_MARQUE: FichierMarque[] = ['logo', 'icone', 'partage'];
export interface Vente {
  /** Page de vente publique à la racine du site. Sans elle, la racine mène à l'espace membre. */
  active: boolean;
  titre: string;
  accroche: string;
  points: string[];
  prix: string;
  mention: string;
  bouton: string;
  /** Lien de paiement (Whop, Stripe Payment Link…). */
  lien: string;
  /** Plan Whop (plan_…) : le paiement Whop s'affiche dans la page et le bouton y mène. */
  planWhop: string;
  /** La vidéo en haut de la page (mêmes hébergeurs que les leçons) et les images, six au plus. */
  video: string;
  images: string[];
  /** Montrer aux visiteurs le nombre de membres, et le nom et la photo du créateur. */
  montrerMembres: boolean;
  montrerCreateur: boolean;
}
export const IMAGES_VENTE_MAX = 6;
export interface Merci { titre: string; texte: string }

export const COULEURS: { nom: string; valeur: string }[] = [
  { nom: 'Black', valeur: '#111111' }, { nom: 'Graphite', valeur: '#3a3a3c' }, { nom: 'Slate', valeur: '#334155' },
  { nom: 'Stone', valeur: '#57534e' }, { nom: 'Ink', valeur: '#1e293b' },
];
export const COULEUR_DEFAUT = '#111111';
export const NOM_DEFAUT = 'Members area';

const DEFAUTS = {
  marque: (): Marque => ({
    nom: process.env.SITE_NAME?.trim() || NOM_DEFAUT, couleur: COULEUR_DEFAUT, emailSupport: null, liens: [],
    description: '', seoTitre: '', seoDescription: '', indexer: false, logo: null, icone: null, partage: null,
  }),
  vente: (): Vente => ({ active: false, titre: '', accroche: '', points: [], prix: '', mention: '', bouton: 'Join', lien: '', planWhop: '', video: '', images: [], montrerMembres: true, montrerCreateur: true }),
  merci: (): Merci => ({ titre: 'Thanks for your purchase', texte: 'Your receipt is on its way by email, with a link to get into your members area.' }),
};

async function lire<T extends object>(cle: keyof typeof DEFAUTS): Promise<T> {
  const defaut = DEFAUTS[cle]() as T;
  try {
    const r = await one<{ valeur: string }>(`select valeur from meta where cle = $1`, [`reglage_${cle}`]);
    return r ? { ...defaut, ...(JSON.parse(r.valeur) as Partial<T>) } : defaut;
  } catch {
    return defaut;
  }
}

export async function ecrire(cle: keyof typeof DEFAUTS, valeur: object): Promise<void> {
  await q(`insert into meta (cle, valeur) values ($1, $2) on conflict (cle) do update set valeur = excluded.valeur`,
    [`reglage_${cle}`, JSON.stringify(valeur)]);
}

export const marque = cache(async (): Promise<Marque> => {
  const m = await lire<Marque>('marque');
  const fichiers = await q<{ cle: string; maj: Date }>(`select cle, maj from fichiers where cle = any($1::text[])`, [FICHIERS_MARQUE]).catch(() => []);
  const version = (cle: FichierMarque) => { const f = fichiers.find((x) => x.cle === cle); return f ? String(new Date(f.maj).getTime()) : null; };
  return { ...m, liens: Array.isArray(m.liens) ? m.liens : [], logo: version('logo'), icone: version('icone'), partage: version('partage') };
});

// L'adresse de l'icône d'onglet : celle déposée, à défaut le logo, à défaut un carré de la couleur de la marque.
export const adresseIcone = (m: Marque) => `/api/marque/icone?v=${m.icone ?? m.logo ?? m.couleur.slice(1)}`;
export const vente = cache(() => lire<Vente>('vente'));
export const merci = cache(() => lire<Merci>('merci'));

export const estCouleur = (v: string) => /^#[0-9a-f]{6}$/i.test(v);
