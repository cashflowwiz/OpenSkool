// Le premier démarrage d'un site neuf. Tant que l'installation n'est pas finie, toutes les pages mènent à /installation.
// Pour que le premier venu ne puisse pas prendre la place du formateur, la création du compte demande un code
// d'installation : SETUP_TOKEN s'il est posé dans les variables, sinon un code tiré au hasard au premier démarrage,
// écrit dans le journal du serveur (et retiré dès qu'il a servi). `npm run installation:code` en tire un nouveau.
// Un site qui ne peut pas encore envoyer d'e-mail garde ce code : son administrateur se reconnecte avec (adminParCode).
import 'server-only';
import { randomInt } from 'node:crypto';
import { q, one } from './db';
import { envoiPossible } from './mail';
import { egaux, empreinte, normaliserEmail } from './securite';

type Requete = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const g = globalThis as unknown as { __installee?: boolean };

export async function installationFaite(): Promise<boolean> {
  if (g.__installee) return true;
  const r = await one(`select 1 from meta where cle = 'installation_faite'`).catch(() => null);
  if (r) g.__installee = true;
  return Boolean(r);
}

export async function terminerInstallation(): Promise<void> {
  await q(`insert into meta (cle, valeur) values ('installation_faite', now()::text) on conflict (cle) do nothing`);
  await oublierCode();
  g.__installee = true;
}

/** Le code a servi : il s'oublie, sauf s'il est encore le seul moyen de se reconnecter. */
export async function oublierCode(): Promise<void> {
  if (envoiPossible()) await q(`delete from meta where cle = 'installation_code'`);
}

export async function formateurCree(): Promise<boolean> {
  return Boolean(await one(`select 1 from users where is_admin limit 1`));
}

function tirerCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const c = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

const normaliser = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

// Tire un nouveau code, n'en garde que l'empreinte, et l'écrit dans le journal du serveur.
export async function nouveauCode(requete: Requete = q): Promise<string> {
  const code = tirerCode();
  await requete(`insert into meta (cle, valeur) values ('installation_code', $1) on conflict (cle) do update set valeur = excluded.valeur`, [empreinte(normaliser(code))]);
  return code;
}

export function annoncerCode(code: string): void {
  console.log(`\n[installation] Setup code: ${code}\n[installation] Open /installation on the site and enter this code to create the creator account.\n`);
}

// Appelé à l'ouverture de la base : un site pas encore installé reçoit un code s'il n'en a pas (en local : à chaque
// démarrage, pour que le code soit toujours sous les yeux dans le terminal).
export async function preparerInstallation(requete: Requete, local: boolean): Promise<void> {
  if (process.env.SETUP_TOKEN?.trim()) return;
  if ((await requete(`select 1 from meta where cle = 'installation_faite'`)).length) return;
  if ((await requete(`select 1 from users where is_admin limit 1`)).length) return;
  const deja = (await requete(`select 1 from meta where cle = 'installation_code'`)).length > 0;
  if (deja && !local) {
    console.log('[installation] Site not set up yet: the setup code was printed in this log on first start (npm run installation:code generates a new one).');
    return;
  }
  annoncerCode(await nouveauCode(requete));
}

export async function codeValide(saisi: string): Promise<boolean> {
  const n = normaliser(saisi);
  if (n.length < 8) return false;
  const env = process.env.SETUP_TOKEN?.trim();
  if (env) return egaux(empreinte(n), empreinte(normaliser(env)));
  const r = await one<{ valeur: string }>(`select valeur from meta where cle = 'installation_code'`);
  return Boolean(r && egaux(empreinte(n), r.valeur));
}

/** Tant qu'aucun e-mail ne peut partir du site, aucun code de connexion n'arriverait : l'administrateur créé à
 *  l'installation entre avec son adresse et le code d'installation. Dès qu'un service d'envoi est réglé, ce code
 *  n'ouvre plus rien. Rend l'identifiant de l'administrateur, ou null sans dire ce qui est faux. */
export async function adminParCode(emailBrut: unknown, code: string): Promise<string | null> {
  if (envoiPossible()) return null;
  const email = normaliserEmail(emailBrut);
  if (!(await codeValide(code)) || !email) return null;
  return (await one<{ id: string }>(`select id from users where email = $1 and is_admin`, [email]))?.id ?? null;
}
