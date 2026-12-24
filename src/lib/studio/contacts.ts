// Les contacts : le centre du studio. Un formulaire, un achat, un e-mail ou un SMS s'accrochent tous à un contact,
// retrouvé par son e-mail (unique) ou, à défaut, par son téléphone.
import 'server-only';
import { q, one, tx } from '../db';
import { jeton, normaliserEmail, empreinte } from '../securite';
import { emettre } from './evenements';

export interface Contact {
  id: string;
  email: string | null;
  phone: string | null;
  first_name: string | null;
  last_name: string | null;
  fields: Record<string, unknown>;
  email_status: 'active' | 'unconfirmed' | 'unsubscribed' | 'bounced' | 'complained';
  sms_status: 'none' | 'opted_in' | 'opted_out';
  source: string | null;
  source_url: string | null;
  first_touch: Provenance | null;
  last_touch: Provenance | null;
  affiliate_id: string | null;
  user_id: string | null;
  token: string;
  confirmed_at: string | null;
  last_activity_at: string | null;
  created_at: string;
}

// D'où vient un contact : les paramètres utm_* de l'adresse, la page d'arrivée, le site d'avant.
export interface Provenance {
  utm_source?: string; utm_medium?: string; utm_campaign?: string; utm_content?: string; utm_term?: string;
  referrer?: string; landing?: string; at: string;
}

const COLONNES = `id, email, phone, first_name, last_name, fields, email_status, sms_status, source, source_url, first_touch, last_touch,
  affiliate_id, user_id, token, confirmed_at, last_activity_at, created_at`;

export function provenance(params: URLSearchParams | Record<string, string | undefined>, referrer?: string | null, landing?: string | null): Provenance {
  const lire = (k: string) => {
    const v = params instanceof URLSearchParams ? params.get(k) : params[k];
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined;
  };
  const p: Provenance = { at: new Date().toISOString() };
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const) { const v = lire(k); if (v) p[k] = v; }
  if (referrer) p.referrer = referrer.slice(0, 300);
  if (landing) p.landing = landing.slice(0, 300);
  return p;
}

// Un numéro au format international (E.164), seul format accepté par Twilio. Un numéro sans indicatif (06…) n'est
// accepté qu'avec l'indicatif du pays choisi dans le formulaire : jamais un pays supposé.
export function normaliserTelephone(v: unknown, indicatif?: string | null): string | null {
  if (typeof v !== 'string') return null;
  let s = v.trim().replace(/[\s().-]/g, '');
  if (!s) return null;
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (!s.startsWith('+')) {
    const ind = indicatif?.replace(/\D/g, '');
    if (!ind) return null;
    s = `+${ind}${s.replace(/^0+/, '')}`;
  }
  return /^\+[1-9]\d{6,14}$/.test(s) ? s : null;
}

export function nomComplet(c: Pick<Contact, 'first_name' | 'last_name' | 'email' | 'phone'>): string {
  return [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email || c.phone || 'Unknown';
}

export async function contactParId(id: string): Promise<Contact | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return one<Contact>(`select ${COLONNES} from contacts where id = $1 and deleted_at is null`, [id]);
}
export async function contactParEmail(email: string): Promise<Contact | null> {
  const e = normaliserEmail(email);
  return e ? one<Contact>(`select ${COLONNES} from contacts where email = $1 and deleted_at is null`, [e]) : null;
}
export async function contactParJeton(token: string): Promise<Contact | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 80) return null;
  return one<Contact>(`select ${COLONNES} from contacts where token = $1 and deleted_at is null`, [token]);
}

export interface EntreeContact {
  email?: string | null;
  phone?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  fields?: Record<string, unknown>;
  source?: string | null;
  source_url?: string | null;
  touch?: Provenance | null;
  affiliate_id?: string | null;
  /** E-mails de marketing en attente de la confirmation (double opt-in). */
  unconfirmed?: boolean;
}

const propre = (v: unknown, max = 80): string | null => (typeof v === 'string' && v.trim() ? v.trim().replace(/[\r\n<>]/g, '').slice(0, max) : null);

// Crée le contact, ou complète celui qui existe : un nom déjà connu n'est pas écrasé par un vide, un champ envoyé
// remplace l'ancien. Émet contact.created ou contact.updated (avec les champs qui ont changé).
export async function enregistrerContact(entree: EntreeContact): Promise<{ contact: Contact; cree: boolean }> {
  const email = entree.email ? normaliserEmail(entree.email) : null;
  const phone = entree.phone ?? null;
  if (!email && !phone) throw new Error('A contact needs an email address or a phone number.');
  const prenom = propre(entree.first_name), nom = propre(entree.last_name);
  const champs = entree.fields ?? {};

  const existant = email ? await contactParEmail(email) : await one<Contact>(`select ${COLONNES} from contacts where phone = $1 and deleted_at is null order by created_at limit 1`, [phone]);
  if (!existant) {
    const r = await one<Contact & { cree: boolean }>(
      `insert into contacts (email, phone, first_name, last_name, fields, source, source_url, first_touch, last_touch, affiliate_id, token, email_status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11)
       on conflict (email) do update set updated_at = now()
       returning ${COLONNES}, (xmax = 0) as cree`,
      [email, phone, prenom, nom, JSON.stringify(champs), propre(entree.source, 120), propre(entree.source_url, 300),
        entree.touch ? JSON.stringify(entree.touch) : null, entree.affiliate_id ?? null, jeton(24), entree.unconfirmed ? 'unconfirmed' : 'active']);
    if (r!.cree) {
      const { cree: _, ...contact } = r!;
      await lierCompte(contact);
      await emettre(contact.id, 'contact.created', { source: contact.source });
      return { contact: (await contactParId(contact.id))!, cree: true };
    }
    return mettreAJour(r!, { email, phone, prenom, nom, champs, entree });
  }
  return mettreAJour(existant, { email, phone, prenom, nom, champs, entree });
}

async function mettreAJour(c: Contact, d: { email: string | null; phone: string | null; prenom: string | null; nom: string | null; champs: Record<string, unknown>; entree: EntreeContact }) {
  const changes: string[] = [];
  if (d.email && !c.email) changes.push('email');
  if (d.phone && d.phone !== c.phone) changes.push('phone');
  if (d.prenom && d.prenom !== c.first_name) changes.push('first_name');
  if (d.nom && d.nom !== c.last_name) changes.push('last_name');
  for (const [k, v] of Object.entries(d.champs)) if (JSON.stringify(c.fields?.[k]) !== JSON.stringify(v)) changes.push(k);
  await q(
    `update contacts set email = coalesce(email, $2), phone = coalesce($3, phone), first_name = coalesce($4, first_name),
       last_name = coalesce($5, last_name), fields = fields || $6::jsonb, last_touch = coalesce($7, last_touch),
       affiliate_id = coalesce(affiliate_id, $8), updated_at = now(),
       -- L'accord SMS vaut pour un numéro : un nouveau numéro repart sans accord.
       sms_status = case when $3::text is not null and $3 is distinct from phone then 'none' else sms_status end
     where id = $1`,
    [c.id, d.email, d.phone, d.prenom, d.nom, JSON.stringify(d.champs), d.entree.touch ? JSON.stringify(d.entree.touch) : null, d.entree.affiliate_id ?? null]);
  if (changes.length) await emettre(c.id, 'contact.updated', { fields: changes });
  const contact = (await contactParId(c.id))!;
  if (!contact.user_id) await lierCompte(contact);
  return { contact, cree: false };
}

// Un contact qui a déjà un compte dans l'espace membre y est relié (même e-mail).
async function lierCompte(c: Contact): Promise<void> {
  if (!c.email || c.user_id) return;
  await q(`update contacts set user_id = u.id from users u where contacts.id = $1 and u.email = $2`, [c.id, c.email]);
}

// ── Les membres de l'espace ─────────────────────────────────────────────────────
// Un membre est aussi un contact dès que le studio est ouvert (src/lib/outils.ts).
export const SOURCE_MEMBRE = 'member';

// Ceux qui étaient déjà là entrent tous d'un coup, quand le studio s'ouvre : avec leur date d'arrivée et leur choix pour
// les e-mails, et sans rien déclencher (ni automatisation ni message), puisqu'ils ne viennent pas d'arriver. Un membre a
// au moins un achat ou un accès offert : un compte sans accès peut porter une adresse jamais vérifiée.
export async function reprendreMembres(): Promise<number> {
  await q(`update contacts c set user_id = u.id from users u where c.user_id is null and c.deleted_at is null and c.email = u.email`);
  const r = await q(
    `with neufs as (
       insert into contacts (email, first_name, last_name, source, user_id, token, email_status, created_at)
       select u.email,
         left(coalesce(nullif(trim(u.prenom), ''), nullif(split_part(trim(u.name), ' ', 1), '')), 80),
         left(coalesce(nullif(trim(u.nom), ''), nullif(trim(substr(trim(u.name), length(split_part(trim(u.name), ' ', 1)) + 1)), '')), 80),
         $1, u.id, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
         case when u.email_notifications then 'active' else 'unsubscribed' end, u.created_at
       from users u where not u.is_admin and exists (select 1 from orders o where o.user_id = u.id)
       on conflict (email) do nothing returning id, created_at)
     insert into events (contact_id, type, data, at)
     select id, 'contact.created', jsonb_build_object('source', $1::text), created_at from neufs returning id`, [SOURCE_MEMBRE]);
  return r.length;
}

// ── Tags ─────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Tag { id: string; name: string }

export async function tagParNom(nom: string): Promise<Tag> {
  const n = nom.trim().slice(0, 60);
  if (!n) throw new Error('A tag needs a name.');
  // « lead » et « Lead » sont le même tag.
  const deja = await one<Tag>(`select id, name from tags where lower(name) = lower($1) order by created_at limit 1`, [n]);
  if (deja) return deja;
  const r = await one<Tag>(`insert into tags (name) values ($1) on conflict (name) do update set name = excluded.name returning id, name`, [n]);
  return r!;
}

export async function tags(): Promise<(Tag & { contacts: number })[]> {
  const rows = await q<Tag & { contacts: number }>(
    `select t.id, t.name, (select count(*) from contact_tags ct join contacts c on c.id = ct.contact_id where ct.tag_id = t.id and c.deleted_at is null)::int as contacts
     from tags t order by lower(t.name)`);
  return rows.map((r) => ({ ...r, contacts: Number(r.contacts) }));
}

export async function tagsDuContact(contactId: string): Promise<Tag[]> {
  return q<Tag>(`select t.id, t.name from contact_tags ct join tags t on t.id = ct.tag_id where ct.contact_id = $1 order by lower(t.name)`, [contactId]);
}

// Ajoute un tag (par son id ou son nom, créé au besoin). N'émet tag.added que si le contact ne l'avait pas.
export async function ajouterTag(contactId: string, tag: { id?: string; name?: string }): Promise<boolean> {
  const t = tag.id ? await one<Tag>(`select id, name from tags where id = $1`, [tag.id]) : tag.name ? await tagParNom(tag.name) : null;
  if (!t) return false;
  const r = await q(`insert into contact_tags (contact_id, tag_id) values ($1, $2) on conflict do nothing returning tag_id`, [contactId, t.id]);
  if (r.length) await emettre(contactId, 'tag.added', { tag_id: t.id, tag: t.name });
  return r.length > 0;
}

export async function retirerTag(contactId: string, tagId: string): Promise<boolean> {
  const t = await one<Tag>(`select id, name from tags where id = $1`, [tagId]);
  if (!t) return false;
  const r = await q(`delete from contact_tags where contact_id = $1 and tag_id = $2 returning tag_id`, [contactId, tagId]);
  if (r.length) await emettre(contactId, 'tag.removed', { tag_id: t.id, tag: t.name });
  return r.length > 0;
}

// ── Accords (e-mail, SMS) ───────────────────────────────────────────────────────────────────────────────────
export interface PreuveAccord { wording?: string | null; source?: string | null; ip?: string | null; user_agent?: string | null; url?: string | null }

async function noterAccord(contactId: string, canal: 'email' | 'sms', statut: 'opted_in' | 'opted_out', p: PreuveAccord): Promise<void> {
  await q(`insert into consents (contact_id, channel, status, wording, source, ip_hash, user_agent, url) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [contactId, canal, statut, p.wording?.slice(0, 1000) ?? null, p.source?.slice(0, 120) ?? null, p.ip ? empreinte(p.ip) : null,
      p.user_agent?.slice(0, 300) ?? null, p.url?.slice(0, 300) ?? null]);
}

// Le statut e-mail d'un contact. bounced et complained ne se lèvent jamais d'eux-mêmes.
export async function changerStatutEmail(contactId: string, statut: Contact['email_status'], p: PreuveAccord = {}): Promise<void> {
  const avant = await one<{ email_status: string }>(`select email_status from contacts where id = $1`, [contactId]);
  if (!avant || avant.email_status === statut) return;
  await tx(async (t) => {
    await t(`update contacts set email_status = $2, confirmed_at = case when $2 = 'active' and confirmed_at is null and $3 then now() else confirmed_at end,
               updated_at = now() where id = $1`, [contactId, statut, avant.email_status === 'unconfirmed']);
  });
  if (statut === 'unsubscribed') { await noterAccord(contactId, 'email', 'opted_out', p); await emettre(contactId, 'email.unsubscribed', {}); }
  if (statut === 'active' && avant.email_status === 'unconfirmed') { await noterAccord(contactId, 'email', 'opted_in', p); await emettre(contactId, 'email.confirmed', {}); }
  if (statut === 'active' && avant.email_status === 'unsubscribed') await noterAccord(contactId, 'email', 'opted_in', p);
  if (statut === 'bounced') await emettre(contactId, 'email.bounced', {});
}

// L'accord SMS : la preuve (texte exact, page, date) est gardée à chaque changement.
export async function changerStatutSms(contactId: string, statut: 'opted_in' | 'opted_out', p: PreuveAccord = {}): Promise<void> {
  const avant = await one<{ sms_status: string }>(`select sms_status from contacts where id = $1`, [contactId]);
  if (!avant || avant.sms_status === statut) return;
  await q(`update contacts set sms_status = $2, updated_at = now() where id = $1`, [contactId, statut]);
  await noterAccord(contactId, 'sms', statut, p);
  await emettre(contactId, statut === 'opted_in' ? 'sms.opted_in' : 'sms.opted_out', { source: p.source ?? null });
}

/** Une commande de cette personne dont l'abonnement ou les échéances courent encore. */
export const paiementsAVenir = async (contactId: string): Promise<string | null> =>
  (await one<{ sale_id: string }>(`select sale_id from subscriptions where contact_id = $1 and status in ('trialing','active','past_due') order by created_at limit 1`, [contactId]))?.sale_id ?? null;

// Efface une personne. Sans achat ni commission, la ligne et tout ce qui s'y rattache disparaissent ; sinon, les montants
// doivent rester (comptabilité) : le contact devient anonyme, son historique et ses messages sont effacés.
/** Faux, et rien n'est effacé, tant qu'elle a des paiements à venir : on la débiterait sans plus savoir qui elle est. */
export async function effacerContact(id: string): Promise<boolean> {
  if (await paiementsAVenir(id)) return false;
  // La reprise d'un compte (studio/reprise) ne garde d'elle que le lien : c'est lui qui empêche un passage suivant, ou celui
  // qui est en train de se faire, de la ramener.
  await q(
    `update import_items i set name = '', data = null, local_id = case when i.kind = 'contact' then c.id else i.local_id end, state = case when i.state = 'read' then 'skipped' else i.state end,
       notes = case when i.kind = 'contact' and i.state = 'read' then '[{"c":"contact_efface"}]'::jsonb else '[]'::jsonb end
     from contacts c where c.id = $1 and ((i.kind = 'contact' and i.local_id = c.id) or (i.kind in ('contact','enrollment') and i.name <> '' and i.name = c.email))`, [id]);
  const compte = await one(`select 1 from sales where contact_id = $1 union all select 1 from commissions k join affiliates a on a.id = k.affiliate_id where a.contact_id = $1 limit 1`, [id]);
  if (!compte) { await q(`delete from contacts where id = $1`, [id]); return true; }
  await tx(async (t) => {
    for (const table of ['events', 'messages_out', 'messages_in', 'contact_tags', 'consents', 'sequence_enrollments', 'automation_runs']) {
      await t(`delete from ${table} where contact_id = $1`, [id]);
    }
    // Le nom tapé sur le bon de commande et l'adresse de livraison partent aussi ; le pays reste, pour la comptabilité.
    await t(`update checkouts set buyer = null where contact_id = $1`, [id]);
    await t(`update sales set shipping = jsonb_build_object('country', shipping->'country') where contact_id = $1 and shipping is not null`, [id]);
    // Un affilié ne garde que ses montants : ni adresse de versement, ni lien tiré de son nom, ni entrée dans son espace.
    await t(`delete from affiliate_sessions where affiliate_id in (select id from affiliates where contact_id = $1)`, [id]);
    await t(`update affiliates set status = 'blocked', payout_email = null, code = 'deleted-' || right(id::text, 12) where contact_id = $1`, [id]);
    await t(`update contacts set email = 'deleted-' || id || '@deleted.invalid', phone = null, first_name = null, last_name = null, fields = '{}',
               source_url = null, first_touch = null, last_touch = null, user_id = null, email_status = 'unsubscribed', sms_status = 'opted_out',
               deleted_at = now(), updated_at = now() where id = $1`, [id]);
  });
  return true;
}
/** Le nom à montrer pour une vente ou une commission : une personne effacée n'en a plus. */
export const estEfface = (email: string | null): boolean => Boolean(email?.endsWith('@deleted.invalid'));
export const nomMontre = (nom: string | null, email: string | null): string | null => (estEfface(email) ? 'Deleted contact' : nom ?? email);

// ── Recherche ───────────────────────────────────────────────────────────────────────────────────────────────
export interface FiltreContacts { texte?: string; tag?: string; statut?: string; limite?: number; decalage?: number }

export async function chercherContacts(f: FiltreContacts): Promise<{ lignes: (Contact & { tags: string[] })[]; total: number }> {
  const conds = ['c.deleted_at is null'];
  const args: unknown[] = [];
  if (f.texte?.trim()) {
    args.push(`%${f.texte.trim().toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
    conds.push(`(c.email like $${args.length} or lower(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')) like $${args.length} or c.phone like $${args.length})`);
  }
  if (f.tag && /^[0-9a-f-]{36}$/i.test(f.tag)) { args.push(f.tag); conds.push(`exists (select 1 from contact_tags ct where ct.contact_id = c.id and ct.tag_id = $${args.length})`); }
  if (f.statut === 'customers') conds.push(`exists (select 1 from sales s where s.contact_id = c.id and s.status in ('paid','partially_refunded'))`);
  if (f.statut === 'unsubscribed') conds.push(`c.email_status in ('unsubscribed','bounced','complained')`);
  if (f.statut === 'sms') conds.push(`c.sms_status = 'opted_in'`);
  const ou = conds.join(' and ');
  const total = Number((await one<{ n: number }>(`select count(*)::int as n from contacts c where ${ou}`, args))!.n);
  args.push(Math.min(f.limite ?? 50, 200), Math.max(f.decalage ?? 0, 0));
  const lignes = await q<Contact & { tags: string[] }>(
    `select ${COLONNES.split(',').map((x) => `c.${x.trim()}`).join(', ')},
       coalesce((select array_agg(t.name order by lower(t.name)) from contact_tags ct join tags t on t.id = ct.tag_id where ct.contact_id = c.id), '{}') as tags
     from contacts c where ${ou} order by c.created_at desc, c.id limit $${args.length - 1} offset $${args.length}`, args);
  return { lignes, total };
}
