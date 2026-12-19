// Les affiliés : leur inscription, leur porte d'entrée (un lien par e-mail, sans compte dans l'espace membre), leurs chiffres.
import 'server-only';
import { cookies } from 'next/headers';
import { q, one } from '../../db';
import { EN_PROD, siteUrl } from '../../config';
import { empreinte, jeton } from '../../securite';
import { slugifier } from '../../format';
import { marque } from '../../marque';
import { envoyer } from '../../mail';
import { esc } from '../../mails';
import { contactParEmail, enregistrerContact, type Contact } from '../contacts';
import { emettre } from '../evenements';
import { lireProgramme } from './programme';

export interface Affilie { id: string; contact_id: string; code: string; status: 'pending' | 'active' | 'blocked'; payout_email: string | null; created_at: string }
const COLONNES = 'id, contact_id, code, status, payout_email, created_at';
const COOKIE = EN_PROD ? '__Host-affilie' : 'affilie_session';
const LIEN_MS = 30 * 60e3, SESSION_MS = 30 * 86400e3;

async function codeLibre(base: string): Promise<string> {
  const b = slugifier(base).slice(0, 30).replace(/-+$/, '');
  const racine = b.length >= 3 && b !== 'untitled' ? b : `partner-${jeton(4).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)}`;
  for (let n = 1; n < 200; n++) {
    const c = n === 1 ? racine : `${racine}-${n}`;
    if (!(await one(`select 1 from affiliates where code = $1`, [c]))) return c;
  }
  return `${racine.slice(0, 20)}-${Date.now().toString(36)}`;
}

/** Fait d'un contact un affilié (sans effet s'il l'est déjà). */
export async function creerAffilie(contact: Contact, o: { statut: 'pending' | 'active'; payout_email?: string | null }): Promise<{ affilie: Affilie; cree: boolean }> {
  const nom = [contact.first_name, contact.last_name].filter(Boolean).join(' ') || contact.email?.split('@')[0] || 'partner';
  for (let essai = 0; essai < 3; essai++) {
    const deja = await one<Affilie>(`select ${COLONNES} from affiliates where contact_id = $1`, [contact.id]);
    if (deja) return { affilie: deja, cree: false };
    const a = await one<Affilie>(`insert into affiliates (contact_id, code, status, payout_email) values ($1,$2,$3,$4) on conflict do nothing returning ${COLONNES}`,
      [contact.id, await codeLibre(nom), o.statut, o.payout_email ?? contact.email]);
    if (a) { await emettre(contact.id, 'affiliate.joined', { affiliate_id: a.id }); return { affilie: a, cree: true }; }
  }
  throw new Error('The affiliate could not be created.');
}

async function ecrireA(email: string, sujet: string, texte: string, bouton: { label: string; url: string }): Promise<void> {
  const m = await marque();
  await envoyer({
    to: email, subject: sujet, flux: 'transactionnel',
    text: `${texte}\n\n${bouton.label}: ${bouton.url}\n\n${m.nom}`,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:16px" cellpadding="0" cellspacing="0"><tr><td style="padding:32px 28px"><p style="margin:0 0 20px;font-size:13px;font-weight:600;color:#6e6e73">${esc(m.nom)}</p><p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1d1d1f">${esc(texte)}</p><p style="margin:22px 0 0"><a href="${esc(bouton.url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">${esc(bouton.label)}</a></p></td></tr></table></td></tr></table></body></html>`,
  });
}

async function nouveauJeton(affilieId: string, kind: 'link' | 'session', ms: number): Promise<string> {
  const t = jeton();
  await q(`delete from affiliate_sessions where expires_at < now()`);
  await q(`insert into affiliate_sessions (token_hash, affiliate_id, kind, expires_at) values ($1,$2,$3,$4)`, [empreinte(t), affilieId, kind, new Date(Date.now() + ms).toISOString()]);
  return t;
}

/** Envoie le lien d'entrée. Ne dit rien à l'appelant d'une adresse inconnue. */
export async function envoyerLien(email: string): Promise<void> {
  const c = await contactParEmail(email);
  const a = c ? await one<Affilie>(`select ${COLONNES} from affiliates where contact_id = $1 and status <> 'blocked'`, [c.id]) : null;
  if (!a || !c?.email) return;
  const t = await nouveauJeton(a.id, 'link', LIEN_MS);
  await ecrireA(c.email, 'Your affiliate space', 'Here is your link to open your affiliate space. It works once, for 30 minutes.', { label: 'Open my affiliate space', url: `${siteUrl()}/affiliation/entrer?t=${t}` });
}

export async function prevenirValide(a: Affilie): Promise<void> {
  const c = await one<{ email: string | null }>(`select email from contacts where id = $1 and deleted_at is null`, [a.contact_id]);
  if (c?.email) await ecrireA(c.email, 'You are now an affiliate', 'Your application is accepted. Your links are ready to share.', { label: 'Get my links', url: `${siteUrl()}/affiliation` });
}

/** Consomme le lien reçu par e-mail et connecte le navigateur. */
export async function entrer(t: string): Promise<boolean> {
  if (!t || t.length > 100) return false;
  const r = await one<{ affiliate_id: string }>(`delete from affiliate_sessions where token_hash = $1 and kind = 'link' and expires_at > now() returning affiliate_id`, [empreinte(t)]);
  if (!r) return false;
  const s = await nouveauJeton(r.affiliate_id, 'session', SESSION_MS);
  (await cookies()).set(COOKIE, s, { httpOnly: true, secure: EN_PROD, sameSite: 'lax', path: '/', maxAge: SESSION_MS / 1000 });
  return true;
}

export async function sortir(): Promise<void> {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await q(`delete from affiliate_sessions where token_hash = $1`, [empreinte(t)]);
  jar.delete(COOKIE);
}

export async function affilieConnecte(): Promise<(Affilie & { email: string | null; nom: string | null }) | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t || t.length > 100) return null;
  return one(
    `select a.id, a.contact_id, a.code, a.status, a.payout_email, a.created_at, c.email, c.first_name as nom
     from affiliate_sessions s join affiliates a on a.id = s.affiliate_id join contacts c on c.id = a.contact_id
     where s.token_hash = $1 and s.kind = 'session' and s.expires_at > now() and a.status <> 'blocked' and c.deleted_at is null`, [empreinte(t)]);
}

/** Une candidature depuis la page publique : le contact, l'affilié, puis le lien d'entrée par e-mail. */
export async function rejoindre(d: { email: string; first_name: string; last_name: string; payout_email: string | null }): Promise<void> {
  const p = await lireProgramme();
  if (!p.actif) return;
  const connu = await contactParEmail(d.email);
  // Un inconnu qui tape l'adresse d'un contact ne change pas sa fiche.
  const contact = connu ?? (await enregistrerContact({ email: d.email, first_name: d.first_name, last_name: d.last_name, source: 'affiliate program', unconfirmed: true })).contact;
  await creerAffilie(contact, { statut: p.validation ? 'pending' : 'active', payout_email: connu ? null : d.payout_email });
  await envoyerLien(d.email);
}

export interface LigneAffilie extends Affilie { nom: string | null; email: string | null; clics: number; contacts: number; ventes: number; gains: { currency: string; cents: number }[] }

export async function listeAffilies(f: { texte?: string; statut?: string } = {}): Promise<LigneAffilie[]> {
  const rows = await q<Omit<LigneAffilie, 'gains'> & { gains: { currency: string; cents: number }[] | null }>(
    `select a.id, a.contact_id, a.code, a.status, a.payout_email, a.created_at, c.email,
       nullif(trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')), '') as nom,
       (select count(*)::int from affiliate_clicks k where k.affiliate_id = a.id) as clics,
       (select count(*)::int from contacts k where k.affiliate_id = a.id and k.deleted_at is null) as contacts,
       (select count(distinct k.sale_id)::int from commissions k where k.affiliate_id = a.id and k.status <> 'canceled' and k.adjusts is null) as ventes,
       (select json_agg(json_build_object('currency', g.currency, 'cents', g.cents)) from
          (select currency, sum(amount_cents)::int as cents from commissions k where k.affiliate_id = a.id and k.status <> 'canceled' group by currency) g) as gains
     from affiliates a join contacts c on c.id = a.contact_id
     where c.deleted_at is null and ($1::text is null or c.email like $1 or a.code like $1 or lower(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')) like $1)
       and ($2::text is null or a.status = $2)
     order by (a.status = 'pending') desc, ventes desc, a.created_at desc limit 500`,
    [f.texte?.trim() ? `%${f.texte.trim().toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null, ['pending', 'active', 'blocked'].includes(f.statut ?? '') ? f.statut : null]);
  return rows.map((r) => ({ ...r, clics: Number(r.clics), contacts: Number(r.contacts), ventes: Number(r.ventes), gains: r.gains ?? [] }));
}
