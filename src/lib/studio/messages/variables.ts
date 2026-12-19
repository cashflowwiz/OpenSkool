// Les variables d'un message : {{first_name|there}} donne le prénom du contact, ou « there » s'il manque. Une variable
// inconnue ou vide, sans texte de remplacement, ne laisse rien. Utilisé tel quel pour les objets et les SMS ; dans le
// corps d'un e-mail, les valeurs passent par src/lib/studio/messages/rendu.ts, qui les échappe.
export type Valeurs = Record<string, string>;

export const VARIABLE = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,39})\s*(?:\|([^{}]*))?\}\}/g;

const propre = (v: string) => v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

export function valeurDe(nom: string, secours: string | undefined, valeurs: Valeurs): string {
  const cle = nom.toLowerCase();
  const v = Object.prototype.hasOwnProperty.call(valeurs, cle) ? propre(valeurs[cle]) : '';
  return v || propre(secours ?? '');
}

export function remplacer(texte: string, valeurs: Valeurs): string {
  return texte.replace(VARIABLE, (_, nom: string, secours?: string) => valeurDe(nom, secours, valeurs));
}

interface Personne { first_name: string | null; last_name: string | null; email: string | null; phone: string | null; fields: Record<string, unknown> }

export function valeursDe(c: Personne): Valeurs {
  const v: Valeurs = {};
  for (const [k, x] of Object.entries(c.fields ?? {})) {
    if (x === null || x === undefined || typeof x === 'object') continue;
    v[k.toLowerCase()] = typeof x === 'boolean' ? (x ? 'Yes' : 'No') : String(x);
  }
  // Les champs de base passent après : un champ personnalisé ne les remplace pas.
  return { ...v, first_name: c.first_name ?? '', last_name: c.last_name ?? '', email: c.email ?? '', phone: c.phone ?? '' };
}

// Les valeurs d'un aperçu : un destinataire fictif, et chaque champ personnalisé montré par son nom.
export function valeursExemple(champs: { key: string; label: string }[]): Valeurs {
  return { ...Object.fromEntries(champs.map((c) => [c.key, c.label])), first_name: 'Alex', last_name: 'Martin', email: 'alex@example.com', phone: '+15005550006' };
}
