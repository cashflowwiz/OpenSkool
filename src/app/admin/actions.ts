'use server';
// Les actions du panel admin. Chacune commence par exigerAdmin() : la page qui affiche le bouton ne
// suffit jamais à autoriser l'action. Chaque changement est inscrit au journal (audit_log).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { q, one } from '@/lib/db';
import { exigerAdmin } from '@/lib/auth';
import { urlSure, cheminSur } from '@/lib/securite';
import { slugifier } from '@/lib/format';
import { annoncer, membresAvecAcces } from '@/lib/notifications';
import { envoyerAnnonce as mailAnnonce } from '@/lib/mails';
import { siteUrl } from '@/lib/config';
import { ecrireReglage } from '@/lib/reglages';
import { fournisseur } from '@/lib/paiements';
import { offrirAcces, accueillir } from '@/lib/paiements/commandes';
import { REF_TOUT } from '@/lib/paiements/acces';
import { ecrire, COULEURS, estCouleur, FICHIERS_MARQUE, IMAGES_VENTE_MAX, type FichierMarque, type Lien } from '@/lib/marque';
import { normaliserEmail } from '@/lib/securite';
import { ecrireOutils, estOutils, outils } from '@/lib/outils';
import { reveiller } from '@/lib/studio/taches';
import { reprendreMembres } from '@/lib/studio/contacts';
import { lireChampImage, lireChampImages } from '@/lib/images';
import { creerInvitation, arreterInvitation, reprendreInvitation } from '@/lib/invitations';
import { PIXELS, ecrirePixel } from '@/lib/pixels';
import { lireVideo } from '@/lib/video';
import { enregistrerNomsNiveaux, NIVEAU_MAX } from '@/lib/points';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (f: FormData, k: string) => { const v = f.get(k); return typeof v === 'string' && UUID.test(v) ? v : null; };
const txt = (f: FormData, k: string, max = 300) => String(f.get(k) ?? '').trim().slice(0, max);

async function journal(acteur: string, action: string, cible: string | null) {
  await q(`insert into audit_log (actor_id, action, target) values ($1, $2, $3)`, [acteur, action, cible]);
}

async function slugLibre(table: 'products' | 'lessons', base: string, productId?: string, sauf?: string): Promise<string> {
  let s = base;
  for (let n = 2; n < 100; n++) {
    const pris = table === 'products'
      ? await one(`select 1 from products where slug = $1 and id <> coalesce($2::uuid, '00000000-0000-0000-0000-000000000000')`, [s, sauf ?? null])
      : await one(`select 1 from lessons where slug = $1 and product_id = $2 and id <> coalesce($3::uuid, '00000000-0000-0000-0000-000000000000')`, [s, productId, sauf ?? null]);
    if (!pris) return s;
    s = `${base.slice(0, 55)}-${n}`;
  }
  return `${base.slice(0, 50)}-${Date.now().toString(36)}`;
}

const VIDEO_INCONNUE = 'Video link not recognized. Paste a YouTube, Vimeo, Wistia, Loom, Bunny Stream, Dailymotion, Google Drive, Cloudflare Stream or Mux link, or the address of an .mp4 file.';

export interface EtatAdmin { ok?: string; erreur?: string }

// --- Produits ---------------------------------------------------------------------------------

export async function creerProduit(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const titre = txt(f, 'title', 120);
  if (!titre) return;
  const slug = await slugLibre('products', slugifier(titre));
  const [p] = await q<{ id: string }>(
    `insert into products (title, slug, position) values ($1, $2, (select coalesce(max(position),0)+1 from products)) returning id`, [titre, slug]);
  await journal(a.id, 'produit.creer', p.id);
  redirect(`/admin/produits/${p.id}`);
}

export async function majProduit(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const pid = id(f, 'id');
  if (!pid) return { erreur: 'Course not found.' };
  const titre = txt(f, 'title', 120);
  if (!titre) return { erreur: 'Title is required.' };
  const slug = slugifier(txt(f, 'slug', 60) || titre);
  if (slug !== await slugLibre('products', slug, undefined, pid)) return { erreur: 'This URL is already used by another course.' };
  const ref = txt(f, 'payment_ref', 80) || null;
  if (ref && !/^[A-Za-z0-9_-]{3,80}$/.test(ref)) return { erreur: 'The payment ID can only contain letters, numbers and _ (prod_…, plan_…, price_…), with no spaces.' };
  const achat = txt(f, 'buy_url', 500);
  if (achat && !urlSure(achat)) return { erreur: 'The checkout link must start with https://.' };
  const image = await lireChampImage(f, 'cover_url');
  if ('erreur' in image) return { erreur: image.erreur };
  const avant = await one<{ published: boolean }>(`select published from products where id = $1`, [pid]);
  const publie = f.get('published') === 'on';
  try {
    await q(`update products set title=$2, slug=$3, description=$4, cover_url=$5, payment_ref=$6, buy_url=$7, published=$8 where id=$1`,
      [pid, titre, slug, txt(f, 'description', 600), image.url, ref, achat ? urlSure(achat) : null, publie]);
  } catch {
    return { erreur: 'This payment ID is already linked to another course.' };
  }
  await journal(a.id, 'produit.modifier', pid);
  if (publie && !avant?.published && f.get('prevenir') === 'on') {
    after(() => annoncer(null, { title: `New: ${titre}`, body: txt(f, 'description', 200), url: `/p/${slug}` }, f.get('email') === 'on'));
  }
  revalidatePath('/', 'layout');
  return { ok: 'Saved.' };
}

export async function supprimerProduit(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const pid = id(f, 'id');
  if (!pid || txt(f, 'confirmation') !== 'DELETE') return;
  await q(`delete from products where id = $1`, [pid]);
  await journal(a.id, 'produit.supprimer', pid);
  redirect('/admin?onglet=contenu');
}

// --- Sections ---------------------------------------------------------------------------------

export async function creerSection(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const pid = id(f, 'product');
  const titre = txt(f, 'title', 120);
  if (!pid || !titre) return;
  await q(`insert into sections (product_id, title, position) values ($1, $2, (select coalesce(max(position),0)+1 from sections where product_id = $1))`, [pid, titre]);
  await journal(a.id, 'section.creer', pid);
  revalidatePath(`/admin/produits/${pid}`);
}

export async function renommerSection(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const sid = id(f, 'id');
  const titre = txt(f, 'title', 120);
  if (!sid || !titre) return;
  const s = await one<{ product_id: string }>(`update sections set title = $2 where id = $1 returning product_id`, [sid, titre]);
  await journal(a.id, 'section.renommer', sid);
  if (s) revalidatePath(`/admin/produits/${s.product_id}`);
}

export async function supprimerSection(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const sid = id(f, 'id');
  if (!sid) return;
  const vide = await one(`select 1 from lessons where section_id = $1 limit 1`, [sid]);
  if (vide) return; // une section qui porte des leçons ne se supprime pas : on supprime ou déplace d'abord ses leçons
  const s = await one<{ product_id: string }>(`delete from sections where id = $1 returning product_id`, [sid]);
  await journal(a.id, 'section.supprimer', sid);
  if (s) revalidatePath(`/admin/produits/${s.product_id}`);
}

// Monte ou descend un élément d'un cran en échangeant sa position avec son voisin.
async function deplacer(table: 'sections' | 'lessons' | 'ctas', eid: string, sens: number, groupe: string | null, colonneGroupe: string | null) {
  const ordre = await q<{ id: string }>(
    `select id from ${table} ${colonneGroupe ? `where ${colonneGroupe} = $1` : ''} order by position, id`, colonneGroupe ? [groupe] : []);
  const i = ordre.findIndex((r) => r.id === eid);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= ordre.length) return;
  [ordre[i], ordre[j]] = [ordre[j], ordre[i]];
  for (let k = 0; k < ordre.length; k++) await q(`update ${table} set position = $2 where id = $1`, [ordre[k].id, k]);
}

export async function deplacerSection(f: FormData): Promise<void> {
  await exigerAdmin();
  const sid = id(f, 'id');
  const s = sid ? await one<{ product_id: string }>(`select product_id from sections where id = $1`, [sid]) : null;
  if (!s || !sid) return;
  await deplacer('sections', sid, f.get('sens') === 'haut' ? -1 : 1, s.product_id, 'product_id');
  revalidatePath(`/admin/produits/${s.product_id}`);
}

// --- Leçons -----------------------------------------------------------------------------------

export async function creerLecon(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const sid = id(f, 'section');
  const titre = txt(f, 'title', 160);
  if (!sid || !titre) return;
  const s = await one<{ product_id: string }>(`select product_id from sections where id = $1`, [sid]);
  if (!s) return;
  const slug = await slugLibre('lessons', slugifier(titre), s.product_id);
  const [l] = await q<{ id: string }>(
    `insert into lessons (product_id, section_id, title, slug, position) values ($1, $2, $3, $4, (select coalesce(max(position),0)+1 from lessons where section_id = $2)) returning id`,
    [s.product_id, sid, titre, slug]);
  await journal(a.id, 'lecon.creer', l.id);
  redirect(`/admin/lecons/${l.id}`);
}

export async function majLecon(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const lid = id(f, 'id');
  const l = lid ? await one<{ product_id: string; published: boolean; pslug: string; ptitle: string }>(
    `select l.product_id, l.published, p.slug as pslug, p.title as ptitle from lessons l join products p on p.id = l.product_id where l.id = $1`, [lid]) : null;
  if (!lid || !l) return { erreur: 'Lesson not found.' };
  const titre = txt(f, 'title', 160);
  if (!titre) return { erreur: 'Title is required.' };
  const slug = slugifier(txt(f, 'slug', 80) || titre);
  if (slug !== await slugLibre('lessons', slug, l.product_id, lid)) return { erreur: 'This URL is already used by another lesson in this course.' };
  const video = txt(f, 'video_url', 500);
  if (video && !lireVideo(video)) return { erreur: VIDEO_INCONNUE };
  const sectionId = id(f, 'section');
  const section = sectionId ? await one(`select 1 from sections where id = $1 and product_id = $2`, [sectionId, l.product_id]) : null;
  const publie = f.get('published') === 'on';
  const corps = String(f.get('body_md') ?? '').slice(0, 100_000);
  await q(
    `update lessons set title=$2, slug=$3, video_url=$4, body_md=$5, is_free_preview=$6, published=$7,
       published_at = case when $7 and published_at is null then now() else published_at end,
       section_id = coalesce($8::uuid, section_id), updated_at = now() where id = $1`,
    [lid, titre, slug, video || null, corps, f.get('is_free_preview') === 'on', publie, section ? sectionId : null]);
  await journal(a.id, 'lecon.modifier', lid);
  let ok = 'Saved.';
  if (publie && !l.published && f.get('prevenir') === 'on') {
    const parEmail = f.get('email') === 'on';
    after(() => annoncer(l.product_id, { title: `New lesson: ${titre}`, body: l.ptitle, url: `/p/${l.pslug}/${slug}` }, parEmail));
    ok = parEmail ? 'Published. Members have been notified in the app and by email.' : 'Published. Members have been notified in the app.';
  }
  revalidatePath('/', 'layout');
  return { ok };
}

export async function deplacerLecon(f: FormData): Promise<void> {
  await exigerAdmin();
  const lid = id(f, 'id');
  const l = lid ? await one<{ section_id: string; product_id: string }>(`select section_id, product_id from lessons where id = $1`, [lid]) : null;
  if (!l || !lid) return;
  await deplacer('lessons', lid, f.get('sens') === 'haut' ? -1 : 1, l.section_id, 'section_id');
  revalidatePath(`/admin/produits/${l.product_id}`);
}

export async function supprimerLecon(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const lid = id(f, 'id');
  if (!lid || txt(f, 'confirmation') !== 'DELETE') return;
  const l = await one<{ product_id: string }>(`delete from lessons where id = $1 returning product_id`, [lid]);
  await journal(a.id, 'lecon.supprimer', lid);
  redirect(l ? `/admin/produits/${l.product_id}` : '/admin?onglet=contenu');
}

// --- Commentaires -----------------------------------------------------------------------------

export async function masquerCommentaire(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const cid = id(f, 'id');
  if (!cid) return;
  await q(`update comments set hidden_at = case when hidden_at is null then now() else null end where id = $1`, [cid]);
  await journal(a.id, 'commentaire.masquer', cid);
  revalidatePath('/', 'layout');
}

// --- Annonces ---------------------------------------------------------------------------------

export async function envoyerAnnonce(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const titre = txt(f, 'title', 160);
  if (!titre) return { erreur: 'Title is required.' };
  const cible = id(f, 'product');
  const lien = cheminSur(txt(f, 'url', 300) || '/accueil', '');
  if (!lien) return { erreur: 'The link must be a page in your space, starting with / (for example /p/my-course).' };
  const parEmail = f.get('email') === 'on';
  await journal(a.id, 'annonce', cible ?? 'tous');
  const r = await annoncer(cible, { title: titre, body: txt(f, 'body', 1000), url: lien }, false);
  if (parEmail) after(() => emailsAnnonce(cible, titre, txt(f, 'body', 1000), lien));
  return { ok: `Announcement sent to ${r.notifies} member${r.notifies === 1 ? '' : 's'}${parEmail ? ', emails on their way' : ''}.` };
}

async function emailsAnnonce(cible: string | null, titre: string, corps: string, lien: string) {
  for (const m of (await membresAvecAcces(cible)).filter((x) => x.email_notifications)) {
    try { await mailAnnonce(m.email, titre, corps, `${siteUrl()}${lien}`, m.unsubscribe_token); } catch (e) { console.error('[annonce]', (e as Error).message); }
  }
}

// --- Encarts ----------------------------------------------------------------------------------

export async function enregistrerEncart(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const cid = id(f, 'id');
  const titre = txt(f, 'title', 120);
  const bouton = txt(f, 'button_label', 40);
  const url = urlSure(txt(f, 'url', 500));
  if (!titre || !bouton) return { erreur: 'Title and button text are required.' };
  if (!url) return { erreur: 'The link must start with https://.' };
  const image = await lireChampImage(f, 'image_url');
  if ('erreur' in image) return { erreur: image.erreur };
  const valeurs = [titre, txt(f, 'body', 300), bouton, url, f.get('active') === 'on', image.url];
  if (cid) await q(`update ctas set title=$2, body=$3, button_label=$4, url=$5, active=$6, image_url=$7 where id=$1`, [cid, ...valeurs]);
  else await q(`insert into ctas (title, body, button_label, url, active, image_url, position) values ($1,$2,$3,$4,$5,$6,(select coalesce(max(position),0)+1 from ctas))`, valeurs);
  await journal(a.id, cid ? 'encart.modifier' : 'encart.creer', cid);
  revalidatePath('/', 'layout');
  return { ok: 'Saved.' };
}

export async function supprimerEncart(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const cid = id(f, 'id');
  if (!cid) return;
  await q(`delete from ctas where id = $1`, [cid]);
  await journal(a.id, 'encart.supprimer', cid);
  revalidatePath('/', 'layout');
}

export async function deplacerEncart(f: FormData): Promise<void> {
  await exigerAdmin();
  const cid = id(f, 'id');
  if (!cid) return;
  await deplacer('ctas', cid, f.get('sens') === 'haut' ? -1 : 1, null, null);
  revalidatePath('/', 'layout');
}

// --- Paiements --------------------------------------------------------------------------------
// Les secrets d'un moyen de paiement, collés par l'admin : vérifiés (forme, et chez le fournisseur quand c'est possible),
// gardés chiffrés, jamais réaffichés. Un champ laissé vide garde la valeur déjà enregistrée.
export async function enregistrerFournisseur(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const four = fournisseur(txt(f, 'fournisseur', 20));
  if (!four) return { erreur: 'Unknown payment provider.' };
  const valeurs = four.reglages.map((r) => [r, String(f.get(r.nom) ?? '').trim()] as const).filter(([, v]) => v);
  if (!valeurs.length) return { erreur: 'Paste at least one value.' };
  for (const [r, v] of valeurs) {
    if (!r.motif.test(v)) return { erreur: `${r.label}: invalid format (expected ${r.exemple}).` };
    if (r.verifier) {
      const refus = await r.verifier(v).catch(() => `${four.nom} isn't responding right now. Try again in a minute.`);
      if (refus) return { erreur: refus };
    }
  }
  try {
    for (const [r, v] of valeurs) await ecrireReglage(r.nom, v);
  } catch (e) {
    return { erreur: (e as Error).message.includes('REGLAGES_CLE') ? 'The server is missing its encryption key (REGLAGES_CLE): nothing was saved.' : 'Couldn\'t save right now. Try again in a minute.' };
  }
  await journal(a.id, `paiement.${four.id}`, valeurs.map(([r]) => r.nom).join(', '));
  revalidatePath('/admin');
  revalidatePath('/installation');
  return { ok: 'Saved.' };
}

// Un produit de paiement qui ouvre tout l'espace (toutes les formations, y compris celles publiées plus tard).
export async function ajouterAccesGlobal(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const ref = txt(f, 'ref', 80);
  const titre = txt(f, 'titre', 120);
  const lien = txt(f, 'lien', 500);
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(ref)) return { erreur: 'The ID can only contain letters, numbers and _ (prod_…, plan_…, price_…).' };
  if (!titre) return { erreur: 'Give it a name (the one your members will see).' };
  if (lien && !urlSure(lien)) return { erreur: 'The checkout link must start with https://.' };
  await q(`insert into acces_global (product_uuid, titre, buy_url) values ($1,$2,$3)
           on conflict (product_uuid) do update set titre = excluded.titre, buy_url = excluded.buy_url`, [ref, titre, lien ? urlSure(lien) : null]);
  await journal(a.id, 'acces_global.ajouter', ref);
  revalidatePath('/', 'layout');
  return { ok: 'Saved.' };
}

export async function retirerAccesGlobal(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const ref = txt(f, 'ref', 80);
  await q(`delete from acces_global where product_uuid = $1`, [ref]);
  await journal(a.id, 'acces_global.retirer', ref);
  revalidatePath('/', 'layout');
}

// Offrir un accès (un invité, un partenaire, un essai) : sans paiement, jamais compté comme revenu.
export async function offrirAccesAdmin(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const email = normaliserEmail(f.get('email'));
  if (!email) return { erreur: 'Invalid email address.' };
  const cible = txt(f, 'cible', 60);
  let ref = REF_TOUT;
  let titre = 'All courses';
  if (cible !== 'tout') {
    const pid = UUID.test(cible) ? cible : null;
    const p = pid ? await one<{ id: string; title: string }>(`select id, title from products where id = $1`, [pid]) : null;
    if (!p) return { erreur: 'Choose a course.' };
    ref = `formation:${p.id}`;
    titre = p.title;
  }
  const r = await offrirAcces(email, ref, titre);
  if (!r.gardee) return { erreur: 'Couldn\'t give access.' };
  await accueillir(r, f.get('prevenir') === 'on');
  await journal(a.id, 'acces.offrir', `${email} ${ref}`);
  revalidatePath('/admin');
  return { ok: r.nouveauxProduits.length ? `Access given to ${email}.` : `${email} already had this access.` };
}

// --- Marque et pages publiques -------------------------------------------------------------------

const TYPES_LOGO: [string, (b: Buffer) => boolean][] = [
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];

// L'identité de l'espace, en trois parties : l'installation (nom, description, logo, couleur, service client),
// l'onglet Identité (les mêmes, plus l'icône d'onglet et les liens du pied de page) et l'onglet Google.
// Chaque partie ne change que ses champs. Sert aussi à l'installation (champ caché « suite » : la page où aller ensuite).
const POIDS_MAX: Record<FichierMarque, number> = { logo: 1_000_000, icone: 1_000_000, partage: 2_000_000 };
const NOMS_FICHIERS: Record<FichierMarque, string> = { logo: 'The logo', icone: 'The tab icon', partage: 'The share image' };

async function lireFichierMarque(f: FormData, cle: FichierMarque): Promise<{ type: string; contenu: Buffer } | 'retirer' | null | { erreur: string }> {
  const v = f.get(cle);
  if (v instanceof File && v.size > 0) {
    if (v.size > POIDS_MAX[cle]) return { erreur: `${NOMS_FICHIERS[cle]} is larger than ${POIDS_MAX[cle] / 1_000_000} MB.` };
    const b = Buffer.from(await v.arrayBuffer());
    const type = TYPES_LOGO.find(([, test]) => test(b))?.[0];
    if (!type) return { erreur: `${NOMS_FICHIERS[cle]} must be a PNG, JPEG or WebP image.` };
    return { type, contenu: b };
  }
  return f.get(`retirer_${cle}`) === 'on' ? 'retirer' : null;
}

export async function enregistrerMarque(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const partie = txt(f, 'partie', 20);
  const avant = await one<{ valeur: string }>(`select valeur from meta where cle = 'reglage_marque'`);
  const m: Record<string, unknown> = avant ? JSON.parse(avant.valeur) : {};

  if (partie === 'seo') {
    m.seoTitre = txt(f, 'seo_titre', 60);
    m.seoDescription = txt(f, 'seo_description', 160);
    m.indexer = f.get('indexer') === 'on';
  } else {
    const nom = txt(f, 'nom', 60);
    if (!nom) return { erreur: 'Name is required.' };
    let couleur = txt(f, 'couleur', 7) || COULEURS[0].valeur;
    if (couleur === 'autre') couleur = txt(f, 'couleur_autre', 7);
    if (!estCouleur(couleur)) return { erreur: 'Colors are written as #RRGGBB, for example #333333.' };
    const support = txt(f, 'email_support', 254);
    if (support && !normaliserEmail(support)) return { erreur: 'The support address isn\'t a valid email address.' };
    if (f.has('liens')) {
      const liens: Lien[] = [];
      for (const ligne of String(f.get('liens') ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 10)) {
        const [x, y] = ligne.includes('|') ? ligne.split('|').map((v) => v.trim()) : ['', ligne];
        const url = urlSure(y);
        if (!url) return { erreur: `Link rejected: ${ligne.slice(0, 60)} (it must start with https://).` };
        liens.push({ nom: x.slice(0, 40) || new URL(url).hostname.replace(/^www\./, ''), url });
      }
      m.liens = liens;
    }
    Object.assign(m, { nom, couleur: couleur.toLowerCase(), emailSupport: support ? normaliserEmail(support) : null, description: txt(f, 'description', 150) });
  }

  // Les fichiers : tous vérifiés avant d'en garder un seul.
  const fichiers: [FichierMarque, Exclude<Awaited<ReturnType<typeof lireFichierMarque>>, null | { erreur: string }>][] = [];
  for (const cle of FICHIERS_MARQUE) {
    if (!f.has(cle) && !f.has(`retirer_${cle}`)) continue;
    const r = await lireFichierMarque(f, cle);
    if (r && typeof r === 'object' && 'erreur' in r) return { erreur: r.erreur };
    if (r) fichiers.push([cle, r]);
  }
  for (const [cle, r] of fichiers) {
    if (r === 'retirer') await q(`delete from fichiers where cle = $1`, [cle]);
    else await q(`insert into fichiers (cle, type, contenu, maj) values ($1, $2, $3, now())
                  on conflict (cle) do update set type = excluded.type, contenu = excluded.contenu, maj = now()`, [cle, r.type, r.contenu]);
  }
  await ecrire('marque', m);
  await journal(a.id, 'marque', partie || 'identite');
  revalidatePath('/', 'layout');
  const suite = cheminSur(txt(f, 'suite', 200), '');
  if (suite) redirect(suite);
  return { ok: 'Saved.' };
}

// La page de vente (racine du site) et la page de remerciement.
export async function enregistrerVente(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const lien = txt(f, 'lien', 500);
  if (lien && !urlSure(lien)) return { erreur: 'The payment link must start with https://.' };
  const plan = txt(f, 'plan_whop', 60);
  if (plan && !/^plan_[A-Za-z0-9]{4,40}$/.test(plan)) return { erreur: 'The Whop plan must start with plan_.' };
  const active = f.get('active') === 'on';
  const titre = txt(f, 'titre', 160);
  if (active && !titre) return { erreur: 'Give the page a title before publishing it.' };
  if (active && !lien && !plan) return { erreur: 'Add a payment link or a Whop plan before publishing the page.' };
  const video = txt(f, 'video', 500);
  if (video && !lireVideo(video)) return { erreur: VIDEO_INCONNUE };
  const images = await lireChampImages(f, 'images', IMAGES_VENTE_MAX);
  if ('erreur' in images) return images;
  await ecrire('vente', {
    active, titre, accroche: txt(f, 'accroche', 2000),
    points: String(f.get('points') ?? '').split('\n').map((l) => l.trim().slice(0, 200)).filter(Boolean).slice(0, 30),
    prix: txt(f, 'prix', 80), mention: txt(f, 'mention', 200), bouton: txt(f, 'bouton', 40) || 'Join',
    lien: lien ? urlSure(lien) : '', planWhop: plan, video, images: images.urls,
    montrerMembres: f.get('montrer_membres') === 'on', montrerCreateur: f.get('montrer_createur') === 'on',
  });
  await ecrire('merci', { titre: txt(f, 'merci_titre', 160) || 'Thanks for your purchase', texte: txt(f, 'merci_texte', 1000) });
  await journal(a.id, 'vente', active ? 'en ligne' : 'hors ligne');
  revalidatePath('/', 'layout');
  return { ok: active ? 'Saved. The sales page is now at the root of the site.' : 'Saved. The root of the site now leads to the member area.' };
}

// Les noms des niveaux du classement : texte libre, 30 caractères au plus, vide pour « Niveau N » seul.
// Ouvrir tout le studio, ou garder l'espace membre seul. Après un changement, on arrive sur l'administration choisie.
export async function enregistrerOutils(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const v = f.get('outils');
  if (!estOutils(v)) return { erreur: 'Choose one of the two.' };
  if (v === (await outils())) return { ok: 'Saved.' };
  if (v === 'tout') await reprendreMembres();
  await ecrireOutils(v);
  reveiller();
  await journal(a.id, 'reglages.outils', v);
  revalidatePath('/', 'layout');
  redirect(v === 'tout' ? '/studio' : '/admin');
}

export async function enregistrerNiveaux(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  await enregistrerNomsNiveaux(Array.from({ length: NIVEAU_MAX }, (_, i) => String(f.get(`niveau${i + 1}`) ?? '')));
  await journal(a.id, 'niveaux', 'noms des niveaux');
  revalidatePath('/admin');
  revalidatePath('/classement');
  return { ok: 'Level names saved.' };
}

// La clé Giphy du bouton GIF de la Communauté, collée par l'admin : gardée chiffrée, jamais réaffichée.
export async function enregistrerGiphy(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const cle = String(f.get('cle') ?? '').trim();
  if (!/^[A-Za-z0-9]{20,64}$/.test(cle)) return { erreur: 'This doesn\'t look like a Giphy API key.' };
  const essai = await fetch(`https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(cle)}&limit=1`, { cache: 'no-store' }).catch(() => null);
  if (!essai?.ok) return { erreur: 'Giphy rejected this key.' };
  try {
    await ecrireReglage('GIPHY_API_KEY', cle);
  } catch (e) {
    return { erreur: (e as Error).message.includes('REGLAGES_CLE') ? 'The server is missing its encryption key: nothing was saved.' : 'Couldn\'t save right now. Try again in a minute.' };
  }
  await journal(a.id, 'giphy', 'clé posée');
  revalidatePath('/admin');
  revalidatePath('/communaute');
  return { ok: 'Key saved. The GIF button is now live in the Community.' };
}


// Les identifiants des pixels de mesure (onglet Pixels). Un champ vide retire le pixel.
export async function enregistrerPixels(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const valeurs: [typeof PIXELS[number], string][] = PIXELS.map((p) => [p, String(f.get(p.nom) ?? '').trim()]);
  for (const [p, v] of valeurs) {
    if (v && !p.motif.test(v)) return { erreur: `${p.label}: invalid ID format (expected ${p.exemple}).` };
  }
  for (const [p, v] of valeurs) await ecrirePixel(p.nom, v);
  await journal(a.id, 'pixels', valeurs.map(([p, v]) => `${p.nom}=${v || '-'}`).join(' '));
  revalidatePath('/', 'layout');
  return { ok: 'Pixels saved.' };
}

// --- Liens d'invitation --------------------------------------------------------------------------

const DUREES = new Set([7, 14, 30, 90, 365]);

export async function creerInvitationAdmin(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  const a = await exigerAdmin();
  const nom = txt(f, 'nom', 80);
  if (!nom) return { erreur: 'Give the link a name so you can find it later (for example “March podcast”).' };
  const cible = txt(f, 'cible', 60);
  let ref = REF_TOUT;
  let titre = 'All courses';
  if (cible !== 'tout') {
    const p = UUID.test(cible) ? await one<{ id: string; title: string }>(`select id, title from products where id = $1`, [cible]) : null;
    if (!p) return { erreur: 'Choose what the link gives access to.' };
    ref = `formation:${p.id}`;
    titre = p.title;
  }
  const duree = Number(txt(f, 'duree', 4)) || null;
  if (duree !== null && !DUREES.has(duree)) return { erreur: 'Unknown duration.' };
  const placesBrut = txt(f, 'places', 6);
  const places = placesBrut ? Number(placesBrut) : null;
  if (places !== null && (!Number.isInteger(places) || places < 1 || places > 100000)) return { erreur: 'Number of spots must be a whole number, at least 1.' };
  const dateBrute = txt(f, 'expire_le', 10);
  let expireLe: Date | null = null;
  if (dateBrute) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateBrute)) return { erreur: 'Invalid date.' };
    expireLe = new Date(`${dateBrute}T23:59:59Z`);
    if (expireLe <= new Date()) return { erreur: 'The end date has already passed.' };
  }
  try {
    await creerInvitation({ nom, cible: ref, titre, dureeJours: duree, places, expireLe, par: a.id });
  } catch (e) {
    return { erreur: (e as Error).message.includes('REGLAGES_CLE') ? 'The server is missing its encryption key (REGLAGES_CLE): the link wasn\'t created.' : 'Couldn\'t create the link right now.' };
  }
  await journal(a.id, 'invitation.creer', nom);
  revalidatePath('/admin');
  return { ok: 'Link created. Copy it from the list below.' };
}

export async function arreterInvitationAdmin(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const id = txt(f, 'id', 40);
  if (!UUID.test(id)) return;
  const retirer = f.get('retirer') === '1';
  await arreterInvitation(id, retirer);
  await journal(a.id, retirer ? 'invitation.arreter_retirer' : 'invitation.arreter', id);
  revalidatePath('/', 'layout');
}

export async function reprendreInvitationAdmin(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const id = txt(f, 'id', 40);
  if (!UUID.test(id)) return;
  await reprendreInvitation(id);
  await journal(a.id, 'invitation.reprendre', id);
  revalidatePath('/admin');
}
