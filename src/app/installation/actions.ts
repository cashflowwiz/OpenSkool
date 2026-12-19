'use server';
// Les étapes de l'installation. La première (le compte du formateur) demande le code d'installation ; les suivantes
// demandent d'être ce formateur, connecté.
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { exigerAdmin, ouvrirSession, creerUtilisateur } from '@/lib/auth';
import { limiter, ipDe, normaliserEmail } from '@/lib/securite';
import { codeValide, formateurCree, installationFaite, oublierCode, terminerInstallation } from '@/lib/installation';
import { contenuDemo } from '@/lib/demo';
import { accueilAdmin, ecrireOutils, estOutils } from '@/lib/outils';

type Etat = { ok?: string; erreur?: string };
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? '').trim().slice(0, max);

export async function creerFormateur(_: Etat, f: FormData): Promise<Etat> {
  if (!(await limiter(`installation:${ipDe(await headers())}`, 10, 900))) return { erreur: 'Too many attempts. Try again in fifteen minutes.' };
  if ((await installationFaite()) || (await formateurCree())) return { erreur: 'The administrator account already exists: log in.' };
  if (!(await codeValide(txt(f, 'code', 40)))) return { erreur: 'Wrong setup code. You got it when you launched the site; otherwise it\'s in the server log.' };
  const email = normaliserEmail(f.get('email'));
  if (!email) return { erreur: 'Invalid email address.' };
  const prenom = txt(f, 'prenom', 60);
  const nom = txt(f, 'nom', 60);
  if (!prenom) return { erreur: 'First name is required.' };
  const u = await creerUtilisateur(email, [prenom, nom].filter(Boolean).join(' '));
  await q(`update users set is_admin = true, prenom = $2, nom = $3, name = $4 where id = $1`, [u.id, prenom, nom || null, [prenom, nom].filter(Boolean).join(' ')]);
  await oublierCode();
  await q(`insert into audit_log (actor_id, action, target) values ($1, 'installation.formateur', $2)`, [u.id, email]);
  await ouvrirSession(u.id);
  redirect('/installation?etape=marque');
}

export async function poserContenu(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const choix = f.get('outils');
  if (estOutils(choix)) await ecrireOutils(choix);
  if (f.get('demo') === 'on') await contenuDemo(q);
  redirect('/installation?etape=paiement');
}

export async function finirInstallation(): Promise<void> {
  const a = await exigerAdmin();
  await terminerInstallation();
  await q(`insert into audit_log (actor_id, action, target) values ($1, 'installation.fin', null)`, [a.id]);
  redirect(await accueilAdmin());
}
