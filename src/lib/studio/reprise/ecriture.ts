// L'écriture de ce qui a été lu et confirmé. Chaque élément s'écrit et se note dans la même transaction : interrompue,
// la reprise repart du suivant ; relancée, elle retrouve le sien.
//
// Rien de ce qui existe ici n'est écrasé : un contact est complété, une formation ou un tunnel reçoit ce qui lui manque.
// Rien ne part : ni e-mail, ni automatisation. Les événements ne vont qu'au journal, les formations et les pages naissent
// hors ligne, les automatisations éteintes. Un désinscrit le reste.
import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from '../../db';
import { siteUrl } from '../../config';
import { slugifier } from '../../format';
import { enregistrerOctets } from '../../images';
import { studioOuvert } from '../../outils';
import { offrirAcces } from '../../paiements/commandes';
import { urlSure } from '../../securite';
import { changerStatutEmail } from '../contacts';
import { choix as choixAutomatisation } from '../automatisations/donnees';
import { lireDeclencheurs, lireEtapes as lireFil } from '../automatisations/modele';
import type { Dons } from '../ventes/acces';
import type { Requete } from '../ventes/lecture';
import { montrerImage } from '../tunnels/etapes';
import { cheminEtape } from '../tunnels/parcours';
import { creer, DATA_GARDEE, element, enfants, enJson, essayer, prochains, ranger, un, type Contexte, type Ligne, type Phase, type Sorte } from './base';
import { arrivees, imagesIci, reecrire, suivre } from './liens';
import { unePage, unTunnel } from './ecriture-tunnels';
import { Carnet } from './phrases';
import { monter, nommer, sansRien, type Trouver } from './regles';
import { CLE_TELEPHONE, couper, estCommunaute, type AccesLu, type CodeLu, type ContactLu, type CoursLu, type MailLu, type PrixLu, type ProduitLu, type RegleLue, type RythmeLu } from './traduire';

const SOURCE = 'systeme.io';

const existe = async (table: 'tags' | 'products' | 'offers' | 'coupons' | 'sequences' | 'broadcasts' | 'automations', id: string | null): Promise<boolean> =>
  Boolean(id) && Boolean(await one(`select 1 from ${table} where id = $1${table === 'sequences' ? ' and archived_at is null' : ''}`, [id]));
const vivants = async (t: Requete, table: 'sections' | 'lessons' | 'prices' | 'sequence_steps', ids: (string | null)[]): Promise<Set<string>> =>
  new Set((await t<{ id: string }>(`select id from ${table} where id = any($1::uuid[])`, [ids.filter(Boolean)])).map((r) => r.id));

// ── Tags et champs ──────────────────────────────────────────────────────────────────────────────────────────
/** Le tag d'ici pour un tag de là-bas, créé s'il le faut. null : il n'est plus dans le compte. */
export async function tagIci(id: string): Promise<string | null> {
  const l = await element('tag', id);
  if (!l) return null;
  if (await existe('tags', l.local_id)) { if (l.state !== 'done') await ranger(q, l, 'kept'); return l.local_id; }
  const long = l.name.length > 60, nom = couper(l.name, 60).trim();
  if (!nom) { await ranger(q, l, 'skipped'); return null; }
  for (let n = 1; ; n++) {
    const essai = n === 1 ? nom : `${couper(l.name, 56).trim()} ${n}`;
    const deja = await one<{ id: string }>(`select id from tags where lower(name) = lower($1) order by created_at limit 1`, [essai]);
    // Deux longs noms que la coupe rend pareils restent deux tags.
    if (deja && long && n < 100 && await one(`select 1 from import_items where kind = 'tag' and local_id = $1 and remote_id <> $2`, [deja.id, id])) continue;
    const cree = deja ?? await one<{ id: string }>(`insert into tags (name) values ($1) on conflict (name) do update set name = excluded.name returning id`, [essai]);
    await ranger(q, l, deja ? 'kept' : 'done', { local: cree!.id });
    return cree!.id;
  }
}
const tags = (x: Contexte) => un(x, 'tag', async (l) => { await tagIci(l.remote_id); });

// Ceux que la lecture a retenus (prevoir.ts), et celui des numéros sans indicatif quand une fiche en a un.
async function champs(x: Contexte): Promise<boolean> {
  const creer = (cle: string, nom: string) => one(`insert into contact_fields (key, label, position) values ($1, $2, (select coalesce(max(position), 0) + 1 from contact_fields)) on conflict (key) do nothing returning key`, [cle, nom]);
  for (const l of await prochains<{ cle: string }>(x.id, 'field', 1000)) await ranger(q, l, (await creer(l.data.cle, l.name || l.data.cle)) ? 'done' : 'kept');
  if (await one(`select 1 from import_items where import_id = $1 and kind = 'contact' and state = 'read' and data->'fields' ? $2 limit 1`, [x.id, CLE_TELEPHONE])) await creer(CLE_TELEPHONE, 'Phone (systeme.io)');
  return true;
}

// ── Contacts ────────────────────────────────────────────────────────────────────────────────────────────────
type ContactNeuf = Pick<ContactLu, 'email' | 'first' | 'last' | 'phone' | 'fields' | 'status' | 'at' | 'url'>;
/** Crée des contacts à leur date d'arrivée, sans rien déclencher, avec ce que le compte dit de leur accord : celui d'une
 *  adresse pas confirmée n'est pas donné. Une adresse déjà connue ne bouge pas. */
async function creerContacts(t: Requete, lot: ContactNeuf[]): Promise<Set<string>> {
  if (!lot.length) return new Set();
  const r = await t<{ id: string }>(
    `with neufs as (
       insert into contacts (email, phone, first_name, last_name, fields, source, source_url, token, email_status, created_at)
       select x.email, x.phone, x.first, x.last, coalesce(x.fields, '{}'), $2, x.url, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), x.status, coalesce(x.at, now())
       from jsonb_to_recordset($1::jsonb) as x(email text, phone text, first text, last text, fields jsonb, url text, status text, at timestamptz)
       on conflict (email) do nothing returning id, created_at, email_status, source_url),
     accords as (
       insert into consents (contact_id, channel, status, source, url, at)
       select id, 'email', case when email_status = 'unsubscribed' then 'opted_out' else 'opted_in' end, $2, source_url, case when email_status = 'unsubscribed' then now() else created_at end
       from neufs where email_status <> 'unconfirmed')
     insert into events (contact_id, type, data, at)
     select id, 'contact.created', jsonb_build_object('source', $2::text), created_at from neufs returning contact_id as id`, [enJson(lot), SOURCE]);
  return new Set(r.map((x) => x.id));
}

const LOT = 500;
async function contacts(x: Contexte): Promise<boolean> {
  const lot = await prochains<ContactLu>(x.id, 'contact', LOT);
  if (!lot.length) return true;
  try { await ecrireContacts(lot); } catch {
    // Une seule fiche peut faire refuser tout le lot : on les reprend une par une.
    await q(`select 1`);
    for (const l of lot) await essayer(l, () => ecrireContacts([l]));
  }
  return false;
}

async function ecrireContacts(lot: Ligne<ContactLu>[]): Promise<void> {
  const ici = await q<{ id: string; email: string | null; email_status: string }>(
    `select id, email, email_status from contacts where deleted_at is null and (id = any($1::uuid[]) or email = any($2::text[]))`,
    [lot.map((l) => l.local_id).filter(Boolean), lot.map((l) => l.data.email)]);
  const parId = new Map(ici.map((c) => [c.id, c])), parEmail = new Map(ici.map((c) => [c.email, c]));
  // Effacé ici depuis un passage précédent : il ne revient pas.
  const effaces = lot.filter((l) => l.local_id && !parId.has(l.local_id)), reste = lot.filter((l) => !effaces.includes(l));
  const connu = (l: Ligne<ContactLu>) => (l.local_id ? parId.get(l.local_id) : parEmail.get(l.data.email)) ?? null;

  // Quelqu'un qui reçoit nos e-mails et qui a dit non là-bas n'en reçoit plus. Une seule fois : réinscrit ici depuis, il le
  // reste, tant que rien n'a changé là-bas. L'inverse n'existe pas : personne n'est réinscrit.
  for (const l of reste) {
    const c = connu(l), etat = l.data.status;
    if (c && c.email_status === 'active' && (etat === 'unsubscribed' || etat === 'bounced') && l.applied?.s !== etat) await changerStatutEmail(c.id, etat, { source: SOURCE });
  }

  const tagsIci = new Map((await q<{ remote_id: string; local_id: string }>(`select remote_id, local_id from import_items where kind = 'tag' and local_id is not null`)).map((r) => [r.remote_id, r.local_id]));
  await tx(async (t) => {
    const crees = await creerContacts(t, reste.filter((l) => !connu(l)).map((l) => l.data));
    const ids = new Map((await t<{ id: string; email: string }>(`select id, email from contacts where deleted_at is null and email = any($1::text[])`, [reste.map((l) => l.data.email)])).map((c) => [c.email, c.id]));
    const lignes = reste.map((l) => { const id = connu(l)?.id ?? ids.get(l.data.email)!; return { l, id, cree: crees.delete(id) }; });

    await t(
      `update contacts c set first_name = coalesce(c.first_name, x.first), last_name = coalesce(c.last_name, x.last), phone = coalesce(c.phone, x.phone), fields = x.fields || c.fields, updated_at = now()
       from jsonb_to_recordset($1::jsonb) as x(id uuid, first text, last text, phone text, fields jsonb)
       where c.id = x.id and ((c.first_name is null and x.first is not null) or (c.last_name is null and x.last is not null) or (c.phone is null and x.phone is not null)
         or exists (select 1 from jsonb_object_keys(x.fields) k where not c.fields ? k))`,
      [enJson(lignes.filter((y) => !y.cree).map(({ l, id }) => ({ id, first: l.data.first, last: l.data.last, phone: l.data.phone, fields: l.data.fields })))]);
    // Un tag retiré ici depuis un passage précédent ne revient pas.
    const paires = lignes.flatMap(({ l, id }) => l.data.tags.filter((g) => !(Array.isArray(l.applied?.t) && l.applied.t.includes(g))).flatMap((g) => { const ici = tagsIci.get(g); return ici ? [[id, ici]] : []; }));
    await t(`insert into contact_tags (contact_id, tag_id) select (p->>0)::uuid, g.id from jsonb_array_elements($1::jsonb) p join tags g on g.id = (p->>1)::uuid on conflict do nothing`, [JSON.stringify(paires)]);
    await t(`update contacts c set user_id = u.id from users u where c.id = any($1::uuid[]) and c.user_id is null and u.email = c.email`, [lignes.map((y) => y.id)]);
    // Les coordonnées ne restent pas dans la reprise : elles sont dans la fiche.
    await t(
      `update import_items i set state = x.state, local_id = coalesce(x.id, i.local_id), applied = coalesce(x.applied, i.applied), notes = i.notes || x.notes, name = '', data = null
       from jsonb_to_recordset($1::jsonb) as x(rid text, id uuid, state text, applied jsonb, notes jsonb) where i.kind = 'contact' and i.remote_id = x.rid`,
      [JSON.stringify([...lignes.map(({ l, id, cree }) => ({ rid: l.remote_id, id, state: cree ? 'done' : 'kept', applied: { s: l.data.status, t: l.data.tags }, notes: [] })),
        ...effaces.map((l) => ({ rid: l.remote_id, id: null, state: 'skipped', applied: null, notes: [{ c: 'contact_efface' }] }))])]);
  });
}

// ── Images ──────────────────────────────────────────────────────────────────────────────────────────────────
// Copiées dans la base du site, comme celles qu'on dépose dans l'éditeur. Au-delà de ce poids, les suivantes restent où
// elles sont, et c'est dit.
const POIDS_MAX = 150_000_000;
async function images(x: Contexte): Promise<boolean> {
  const lot = await prochains(x.id, 'image', 4);
  if (!lot.length) return true;
  await Promise.all(lot.map((l) => essayer(l, async () => {
    const deja = l.local_id ? await montrerImage(l.local_id) : null;
    const dire = (state: 'done' | 'kept' | 'skipped', data: Record<string, unknown>, local: string | null, notes: { c: string; v?: string }[] = []) =>
      q(`update import_items set state = $3, data = $4::jsonb, local_id = coalesce($5::uuid, local_id), notes = $6::jsonb where kind = $1 and remote_id = $2`, ['image', l.remote_id, state, JSON.stringify(data), local, JSON.stringify(notes)]);
    if (deja) { await dire('kept', { url: deja }, l.local_id); return; }
    const recue = (x.c.octets ?? 0) >= POIDS_MAX ? 'distante' : await x.env.image(l.remote_id);
    if (recue === 'absente') { await dire('skipped', { absente: true }, null); return; }
    const gardee = recue === 'distante' ? null : await enregistrerOctets(recue);
    if (!gardee || 'erreur' in gardee) { await dire('skipped', {}, null, [{ c: 'image_distante', v: nomDeFichier(l.remote_id) }]); return; }
    x.c.octets = (x.c.octets ?? 0) + (recue as Buffer).length;
    await dire('done', { url: await montrerImage(gardee.id) }, gardee.id);
  })));
  return false;
}
/** L'image d'une formation ou d'un produit : copiée ici, sinon là où elle est restée ; perdue quand elle n'existe plus. */
async function couverture(url: string | null): Promise<{ url: string | null; perdue: boolean }> {
  const i = url ? await element<{ absente?: boolean } | null>('image', url) : null, perdue = Boolean(i?.data?.absente);
  return { url: i?.local_id ? `/api/image/${i.local_id}` : perdue ? null : url, perdue };
}
const nomDeFichier = (u: string): string => { try { return decodeURIComponent(new URL(u).pathname.split('/').pop() || u).slice(0, 120); } catch { return u.slice(0, 120); } };

// ── Formations et accès ─────────────────────────────────────────────────────────────────────────────────────
function libre(pris: Set<string>, base: string, max: number): string {
  let s = base.slice(0, max);
  for (let n = 2; pris.has(s); n++) s = `${base.slice(0, max - 5)}-${n}`;
  pris.add(s);
  return s;
}

const cours = (x: Contexte) => un<CoursLu>(x, 'course', async (l) => {
  const ici = await existe('products', l.local_id), carnet = new Carnet();
  const modules = await enfants<{ title: string }>(x.id, 'module', l.remote_id);
  const lecons = new Map(await Promise.all(modules.map(async (m) => [m.remote_id, await enfants<{ title: string }>(x.id, 'lesson', m.remote_id)] as const)));
  const image = await couverture(ici ? null : l.data.image);
  if (image.perdue) carnet.noter('cours_image', l.data.title);
  await creer(l, async (t) => {
    const id = ici ? l.local_id! : randomUUID();
    if (!ici) {
      const slug = libre(new Set((await t<{ slug: string }>(`select slug from products`)).map((r) => r.slug)), slugifier(l.data.title), 60);
      await t(`insert into products (id, slug, title, description, cover_url, position) values ($1, $2, $3, $4, $5, (select coalesce(max(position), 0) + 1 from products))`,
        [id, slug, l.data.title, l.data.description, image.url]);
    }
    // Dans une formation déjà là, une section ou une leçon supprimée ici ne revient pas.
    const restent = ici ? await vivants(t, 'sections', modules.map((m) => m.local_id)) : new Set<string>();
    const slugs = new Set((await t<{ slug: string }>(`select slug from lessons where product_id = $1`, [id])).map((r) => r.slug));
    for (const m of modules) {
      const connu = ici && m.local_id !== null;
      const siennes = lecons.get(m.remote_id) ?? [];
      if (connu && !restent.has(m.local_id!)) { for (const e of [m, ...siennes]) await ranger(t, e, e.local_id ? 'kept' : 'skipped'); continue; }
      const section = connu ? m.local_id! : randomUUID();
      if (!connu) await t(`insert into sections (id, product_id, title, position) values ($1, $2, $3, $4)`, [section, id, m.data.title, m.position]);
      await ranger(t, m, connu ? 'kept' : 'done', { local: section });
      for (const c of siennes) {
        if (ici && c.local_id) { await ranger(t, c, 'kept'); continue; }
        const lecon = randomUUID();
        await t(`insert into lessons (id, product_id, section_id, title, slug, position) values ($1, $2, $3, $4, $5, $6)`, [lecon, id, section, c.data.title, libre(slugs, slugifier(c.data.title), 80), c.position]);
        await ranger(t, c, 'done', { local: lecon });
      }
    }
    await ranger(t, l, ici ? 'kept' : 'done', { local: id, notes: carnet.notes() });
  });
});

// L'accès de chaque élève, donné une seule fois : fermé ici depuis, il le reste. Personne n'est prévenu, et un désinscrit ne
// reçoit pas non plus les e-mails de l'espace membre.
async function acces(x: Contexte): Promise<boolean> {
  const lot = await prochains<AccesLu>(x.id, 'enrollment', 20);
  if (!lot.length) return true;
  const ici = new Map((await q<{ remote_id: string; id: string; title: string }>(`select i.remote_id, p.id, p.title from import_items i join products p on p.id = i.local_id where i.kind = 'course'`)).map((r) => [r.remote_id, r]));
  for (const l of lot) {
    await essayer(l, async () => {
      const f = ici.get(l.data.cours), { email, status } = l.data;
      if (l.applied) return ranger(q, l, 'kept');
      if (!f) return ranger(q, l, 'skipped', { notes: [{ c: 'acces_sans_cours', v: email }] });
      if (await one(`select 1 from import_items i where i.kind = 'contact' and i.remote_id = $1 and i.local_id is not null and not exists (select 1 from contacts c where c.id = i.local_id and c.deleted_at is null)`, [l.data.contact])) return ranger(q, l, 'skipped', { notes: [{ c: 'contact_efface' }] });
      // Le contact d'abord, sans bruit : un nouveau membre en créerait un, et ses automatisations partiraient. Quand le site
      // n'ouvre que l'espace membre, il n'a pas de contacts : ils se créeront le jour où le reste s'ouvrira.
      if (await studioOuvert()) await tx((t) => creerContacts(t, [{ email, first: null, last: null, phone: null, fields: {}, status, at: null, url: null }]));
      const neuf = !(await one(`select 1 from users where email = $1`, [email]));
      await offrirAcces(email, `formation:${f.id}`, f.title, `sio_${l.remote_id}`);
      if (neuf) {
        await q(`update users u set name = coalesce(u.name, (select nullif(trim(concat_ws(' ', c.first_name, c.last_name)), '') from contacts c where c.email = u.email)),
                   email_notifications = not ($2::boolean or exists (select 1 from contacts c where c.email = u.email and c.email_status in ('unsubscribed','bounced','complained')))
                 where u.email = $1`, [email, status === 'unsubscribed' || status === 'bounced']);
      }
      await ranger(q, l, 'done', { applied: { ouvert: true } });
    });
  }
  return false;
}

// ── Produits, prix, codes ───────────────────────────────────────────────────────────────────────────────────
const local = async (kind: Sorte, id: string): Promise<string | null> => (await element(kind, id))?.local_id ?? null;

const produits = (x: Contexte) => un<ProduitLu>(x, 'product', async (l) => {
  const ici = await existe('offers', l.local_id), carnet = new Carnet(), d = l.data;
  const prix = await enfants<PrixLu | null>(x.id, 'price', l.remote_id);
  const dons: Dons = {}, image = await couverture(ici ? null : d.image);
  if (image.perdue) carnet.noter('produit_image');
  if (!ici) {
    const ouverts: string[] = [], poses: string[] = [];
    for (const c of d.cours) { const f = await local('course', c); if (await existe('products', f)) ouverts.push(f!); else carnet.noter(estCommunaute(c) ? 'produit_communaute' : 'produit_cours', (await element('course', c))?.name || undefined); }
    for (const g of d.tags) { const f = await tagIci(g); if (f) poses.push(f); }
    Object.assign(dons, ouverts.length ? { courses: ouverts } : {}, poses.length ? { tags: poses } : {}, d.files.length ? { files: d.files } : {});
  }
  await creer(l, async (t) => {
    const id = ici ? l.local_id! : randomUUID();
    if (!ici) await t(`insert into offers (id, name, description, kind, grants, image_url, sales_limit) values ($1, $2, $3, $4, $5::jsonb, $6, $7)`, [id, d.name, d.description, d.kind, enJson(dons), image.url, d.stock]);
    for (const p of prix) {
      if (p.state === 'skipped' || !p.data) continue;
      if (ici && p.local_id) { await ranger(t, p, 'kept'); continue; }
      const pid = randomUUID(), v = p.data;
      await t(`insert into prices (id, offer_id, label, type, amount_cents, currency, interval, interval_count, installments, trial_days, position)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(select coalesce(max(position) + 1, 0) from prices where offer_id = $2))`,
        [pid, id, v.label, v.type, v.amount_cents, v.currency, v.interval, v.interval_count, v.installments, v.trial_days]);
      await ranger(t, p, 'done', { local: pid });
    }
    await ranger(t, l, ici ? 'kept' : 'done', { local: id, notes: carnet.notes() });
  });
});

const codes = (x: Contexte) => un<CodeLu>(x, 'coupon', async (l) => {
  if (await existe('coupons', l.local_id)) return ranger(q, l, 'kept');
  const d = l.data;
  if (await one(`select 1 from coupons where code = $1`, [d.code])) return ranger(q, l, 'skipped', { notes: [{ c: 'code_deja', v: d.code }] });
  // Les offres des pages qui l'acceptaient. Sans aucune, le code vaudrait ici pour tout : il naît éteint.
  const offres = (await q<{ id: string }>(
    `select distinct o.id from import_items s join import_items p on p.kind = 'product' and p.remote_id = s.data->>'produit' join offers o on o.id = p.local_id
     where s.import_id = $1 and s.kind = 'step' and s.data->'codes' ? $2`, [x.id, l.remote_id])).map((r) => r.id);
  await creer(l, async (t) => {
    const [c] = await t<{ id: string }>(
      `insert into coupons (code, name, kind, value, currency, offer_ids, recurring, max_uses, expires_at, archived_at) values ($1,$2,$3,$4,$5,$6::uuid[],true,$7,$8,case when $9 then null else now() end) returning id`,
      [d.code, d.name, d.kind, d.value, d.currency, offres, d.max, d.expires, d.actif && offres.length > 0]);
    await ranger(t, l, 'done', { local: c.id, notes: d.actif && !offres.length ? [{ c: 'code_detache', v: d.code }] : [] });
  });
});

// ── E-mails ─────────────────────────────────────────────────────────────────────────────────────────────────
/** Le texte d'un message, ses images copiées ici et ses liens vers les pages reprises. */
async function corps(md: string): Promise<string> {
  const [vers, imgs] = await Promise.all([arrivees(), imagesIci()]);
  return reecrire(md, (u) => suivre(u, vers), imgs);
}

const campagnes = (x: Contexte) => un(x, 'campaign', async (l) => {
  const ici = await existe('sequences', l.local_id);
  const mails = await enfants<(MailLu & RythmeLu & { active: boolean }) | null>(x.id, 'mail', l.remote_id);
  const textes = new Map(await Promise.all(mails.map(async (m) => [m.remote_id, m.data?.body_md ? await corps(m.data.body_md) : ''] as const)));
  await creer(l, async (t) => {
    const id = ici ? l.local_id! : randomUUID();
    if (!ici) await t(`insert into sequences (id, name) values ($1, $2)`, [id, l.name]);
    for (const m of mails) {
      if (m.state === 'skipped' || !m.data) continue;
      if (ici && m.local_id) { await ranger(t, m, 'kept'); continue; }
      const e = m.data, eid = randomUUID();
      // Dans une séquence où des gens avancent déjà, un nouvel e-mail naît éteint : la reprise n'écrit à personne.
      await t(`insert into sequence_steps (id, sequence_id, position, channel, delay_minutes, send_time, days, subject, preview, body_md, active)
               values ($1, $2, (select coalesce(max(position) + 1, 0) from sequence_steps where sequence_id = $2), 'email', $3, $4, $5::int[], $6, $7, $8, $9)`,
        [eid, id, e.delay_minutes, e.send_time, e.days, e.subject, e.preview, textes.get(m.remote_id), e.active && !ici]);
      await ranger(t, m, 'done', { local: eid });
    }
    await ranger(t, l, ici ? 'kept' : 'done', { local: id });
  });
});

const brouillons = (x: Contexte) => un<MailLu & { inclure: string[]; exclure: string[] }>(x, 'newsletter', async (l) => {
  if (await existe('broadcasts', l.local_id)) return ranger(q, l, 'kept');
  const vers = async (ids: string[]) => (await Promise.all(ids.map(tagIci))).filter((v): v is string => v !== null);
  const [inclure, exclure, texte] = [await vers(l.data.inclure), await vers(l.data.exclure), await corps(l.data.body_md)];
  await creer(l, async (t) => {
    const [b] = await t<{ id: string }>(`insert into broadcasts (channel, subject, preview, body_md, include_tags, exclude_tags) values ('email', $1, $2, $3, $4::uuid[], $5::uuid[]) returning id`, [l.data.subject, l.data.preview, texte, inclure, exclure]);
    await ranger(t, l, 'done', { local: b.id });
  });
});

// ── Règles ──────────────────────────────────────────────────────────────────────────────────────────────────
/** Ce qu'une règle désigne, retrouvé ici. */
const retrouver: Trouver = async (c) => {
  if (c.quoi === 'tag') { const id = await tagIci(c.id); return id ? { id } : null; }
  if (c.quoi === 'vente') {
    const produit = (await element<{ produit?: string | null } | null>('step', c.id))?.data?.produit;
    const id = produit ? await local('product', produit) : null;
    return id ? { id } : null;
  }
  if (c.quoi === 'step') return one<{ id: string; tunnel: string }>(`select s.id, s.funnel_id as tunnel from import_items i join funnel_steps s on s.id = i.local_id where i.kind = 'step' and i.remote_id = $1`, [c.id]);
  const table = c.quoi === 'course' ? 'products' : c.quoi === 'lesson' ? 'lessons' : 'sequences';
  return one<{ id: string }>(`select t.id from import_items i join ${table} t on t.id = i.local_id where i.kind = $1 and i.remote_id = $2`, [c.quoi, c.id]);
};

const regles = (x: Contexte) => un<RegleLue>(x, 'rule', async (l) => {
  if (await existe('automations', l.local_id)) return ranger(q, l, 'kept');
  const carnet = new Carnet(), fil = await monter(l.data, retrouver, carnet), notes = [...l.notes, ...carnet.notes()];
  if (!fil.triggers.length || !fil.steps.length) return ranger(q, l, 'skipped', { notes: sansRien(notes) });
  const steps = await Promise.all(fil.steps.map(async (e) => (e.type === 'send_email' ? { ...e, body_md: await corps(e.body_md) } : e)));
  const nom = nommer(fil, await choixAutomatisation(), notes);
  await creer(l, async (t) => {
    const [a] = await t<{ id: string }>(`insert into automations (name, triggers, steps, reentry) values ($1, $2::jsonb, $3::jsonb, true) returning id`, [nom, enJson(lireDeclencheurs(fil.triggers)), enJson(lireFil(steps))]);
    await t(`update import_items set name = $3 where kind = $1 and remote_id = $2`, ['rule', l.remote_id, nom]);
    await ranger(t, l, 'done', { local: a.id, notes: carnet.notes() });
  });
});

// ── Ce qui attendait les pages ──────────────────────────────────────────────────────────────────────────────
// Où s'achète une formation : l'étape qu'elle nommait là-bas, à sa nouvelle adresse. Et le prix d'une version épuisée, posé
// sur ses pages comme les autres, s'archive : il y revient dès qu'on le rétablit.
async function apresLesPages(x: Contexte): Promise<boolean> {
  const cours = await q<Ligne<CoursLu> & { a: string | null; b: string | null }>(
    `select i.kind, i.remote_id, i.local_id, f.slug as a, s.slug as b from import_items i left join import_items e on e.kind = 'step' and e.remote_id = i.data->>'vente'
       left join funnel_steps s on s.id = e.local_id left join funnels f on f.id = s.funnel_id
     where i.import_id = $1 and i.kind = 'course' and i.state = 'done' and i.data->>'vente' is not null`, [x.id]);
  for (const c of cours) {
    const url = c.a && c.b ? urlSure(`${siteUrl()}${cheminEtape(c.a, c.b)}`) : null;
    if (url) await q(`update products set buy_url = $2 where id = $1 and buy_url is null`, [c.local_id, url]);
    else await ranger(q, c, 'done', { notes: [{ c: 'cours_vente' }] });
  }
  await q(`update prices p set archived_at = now() from import_items i where i.import_id = $1 and i.kind = 'price' and i.state = 'done' and i.data ? 'epuise' and p.id = i.local_id and p.archived_at is null`, [x.id]);
  return true;
}

// ── La fin ──────────────────────────────────────────────────────────────────────────────────────────────────
// Ce qui a été écrit n'a plus à rester ici. Les noms des personnes ne restent que là où il y a quelque chose à faire.
async function finir(x: Contexte): Promise<boolean> {
  await q(`update import_items set data = ${DATA_GARDEE},
      name = case when kind in ('contact','enrollment') and (state in ('done','kept') or notes @> '[{"c":"contact_efface"}]') then '' else name end
    where import_id = $1`, [x.id]);
  return true;
}

export const ECRITURE: Phase[] = [
  { nom: 'tags', pour: ['contacts'], pas: tags },
  { nom: 'fields', pour: null, pas: champs },
  { nom: 'contacts', pour: ['contacts'], pas: contacts },
  { nom: 'images', pour: ['courses', 'products', 'funnels', 'emails', 'rules'], pas: images },
  { nom: 'courses', pour: ['courses'], pas: cours },
  { nom: 'enrollments', pour: ['courses'], pas: acces },
  { nom: 'products', pour: ['products'], pas: produits },
  { nom: 'coupons', pour: ['products'], pas: codes },
  { nom: 'funnels', pour: ['funnels'], pas: unTunnel },
  { nom: 'pages', pour: ['funnels'], pas: unePage },
  { nom: 'sales', pour: ['courses', 'products'], pas: apresLesPages },
  { nom: 'campaigns', pour: ['emails'], pas: campagnes },
  { nom: 'newsletters', pour: ['emails'], pas: brouillons },
  { nom: 'rules', pour: ['rules'], pas: regles },
  { nom: 'end', pour: null, pas: finir },
];
