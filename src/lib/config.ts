// Les réglages lus dans l'environnement, en un seul endroit. La marque (nom, logo, couleur) est en base : src/lib/marque.ts.
export function siteUrl(): string {
  return (process.env.SITE_URL?.trim() || 'http://localhost:3210').replace(/\/+$/, '');
}

export const EN_PROD = process.env.NODE_ENV === 'production';

// Un site de démonstration ouvert à tous (DEMO_SITE) : n'importe qui paie avec les cartes d'essai, ces commandes
// comptent dans les chiffres, et aucun e-mail ni SMS ne part, même avec un service d'envoi réglé : ils sont seulement
// notés envoyés. Jamais sur un vrai site.
export const siteDemo = (): boolean => { const d = process.env.DEMO_SITE?.trim(); return Boolean(d && !d.includes('{')); };

// Les administrateurs : le formateur créé à l'installation (users.is_admin, chargé de la base à chaque requête par
// src/lib/auth.ts), plus les adresses de ADMIN_EMAILS, séparées par des virgules.
const g = globalThis as unknown as { __adminsBase?: Set<string> };

export function definirAdminsBase(emails: string[]): void {
  g.__adminsBase = new Set(emails.map((e) => e.toLowerCase()));
}

export function adminEmails(): Set<string> {
  const env = (process.env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@') && !e.includes('{'));
  return new Set([...env, ...(g.__adminsBase ?? [])]);
}

export function estAdmin(email: string): boolean {
  return adminEmails().has(email.toLowerCase());
}

// Le fuseau horaire des dates affichées et des revenus par jour (TIMEZONE, par défaut UTC), et la devise
// affichée quand aucun paiement n'en donne (CURRENCY, par défaut USD).
export function fuseau(): string {
  const t = process.env.TIMEZONE?.trim();
  return t && /^[A-Za-z_]+(\/[A-Za-z_+-]+){0,2}$/.test(t) ? t : 'UTC';
}
export function deviseParDefaut(): string {
  const d = process.env.CURRENCY?.trim().toUpperCase();
  return d && /^[A-Z]{3}$/.test(d) ? d : 'USD';
}

// La caisse Whop vise le bac à sable de Whop (WHOP_SANDBOX=1), pour essayer un achat avec une carte de test.
export const whopEssai = () => process.env.WHOP_SANDBOX?.trim() === '1';
