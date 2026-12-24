// L'écriture des tunnels repris. D'abord les tunnels et leurs étapes, vides : une page peut mener à une autre, il faut
// donc que toutes aient leur adresse. Les pages ensuite, avec leurs liens, leurs images et leurs prix. Tout naît hors ligne.
import 'server-only';
import { randomUUID } from 'node:crypto';
import { q } from '../../db';
import { slugifier } from '../../format';
import { enregistrerPage, enregistrerPrix, lireEtapes, lireTunnel, majReglages, slugTunnelLibre } from '../tunnels/etapes';
import { pageModele, type Genre, type Modele } from '../tunnels/modeles';
import { tousLesBlocs, type Bloc } from '../tunnels/pages';
import { raccrocher } from './ancres';
import { creer, element, enfants, ranger, un, type Contexte } from './base';
import type { EtapeLue } from './lecture';
import { arriveeDe, arrivees, imagesIci, reecrire, suivre, type Arrivee } from './liens';
import { Carnet } from './phrases';
import { butDuTunnel, ceQueVend, genreEtape, type PrixConnu } from './traduire';

// L'adresse d'une étape reprend la fin de l'ancienne, quand elle veut dire quelque chose : « 52f9b6c3 » ou
// « 16634ae3-f18f5ca3 » ne sont que des numéros tirés au hasard.
const NUMERO = /^(?=[a-f]*\d)[0-9a-f]{6,}(?:-(?=[a-f]*\d)[0-9a-f]{4,})*$/;
function adresseDe(url: string | null, nom: string, prises: Set<string>): string {
  let s = '';
  try { s = slugifier(decodeURIComponent(new URL(url ?? '').pathname.split('/').filter(Boolean).pop() ?? '')); } catch { /* sans adresse, le nom suffit */ }
  if (!s || s === 'untitled' || /^\d+$/.test(s) || NUMERO.test(s)) s = slugifier(nom);
  let libre = s;
  for (let n = 2; prises.has(libre); n++) libre = `${s.slice(0, 55)}-${n}`;
  prises.add(libre);
  return libre;
}

const DEPARTS: Record<string, Modele> = { webinar_registration: 'webinar_optin', webinar_session: 'webinar_page', webinar_thank_you: 'webinar_thankyou', opt_in_thank_you_page: 'optin_thankyou' };

export const unTunnel = (x: Contexte) => un<{ types: string[] }>(x, 'funnel', async (l) => {
  const etapes = await enfants<EtapeLue | null>(x.id, 'step', l.remote_id);
  const ici = l.local_id ? await lireTunnel(l.local_id) : null;
  const slug = ici ? ici.slug : await slugTunnelLibre(slugifier(l.name));
  const prises = new Set(ici ? (await lireEtapes(ici.id)).map((e) => e.slug) : []);
  // Les étapes d'un passage arrêté trop tôt : elles ont leur adresse, leur page reste à écrire.
  const vides = new Set(ici ? (await q<{ id: string }>(`select s.id from funnel_steps s where s.funnel_id = $1 and not exists (select 1 from page_revisions r where r.step_id = s.id)`, [ici.id])).map((e) => e.id) : []);
  await creer(l, async (t) => {
    const id = ici?.id ?? randomUUID();
    if (!ici) await t(`insert into funnels (id, name, slug, goal) values ($1, $2, $3, $4)`, [id, l.name, slug, butDuTunnel(l.data.types)]);
    for (const e of etapes) {
      if (e.state === 'skipped' || !e.data) continue;
      // Une étape déjà reprise garde tout ce qui a été fait ici, sa suppression comprise.
      if (ici && e.local_id) { if (!vides.has(e.local_id)) await ranger(t, e, 'kept'); continue; }
      const kind = genreEtape(e.data.type), eid = randomUUID();
      await t(`insert into funnel_steps (id, funnel_id, kind, name, slug, position, page, published) values ($1, $2, $3, $4, $5, $6, $7::jsonb, false)`,
        [eid, id, kind, e.name, adresseDe(e.data.url, e.name, prises), e.position, JSON.stringify(pageModele(DEPARTS[e.data.type] ?? kind, kind === 'page' ? e.name : l.name))]);
      // Elle reste à écrire : sa page vient à la phase suivante.
      await t(`update import_items set local_id = $2 where kind = 'step' and remote_id = $1`, [e.remote_id, eid]);
    }
    await ranger(t, l, ici ? 'kept' : 'done', { local: id });
  });
});

// ── Les pages ───────────────────────────────────────────────────────────────────────────────────────────────
interface Reperes { tunnel: string; vers: Map<string, Arrivee>; images: Map<string, string | null>; carnet: Carnet }

function replacer(blocs: Bloc[], r: Reperes): Bloc[] {
  const texte = (md: string) => reecrire(md, (u) => suivre(u, r.vers), r.images);
  return blocs.flatMap((b): Bloc[] => {
    switch (b.type) {
      case 'section': { const blocks = replacer(b.blocks, r); return blocks.length ? [{ ...b, blocks }] : []; }
      case 'columns': return [{ ...b, cols: b.cols.map((c) => replacer(c, r)) }];
      case 'text': { const md = texte(b.md); return md ? [{ ...b, md }] : []; }
      case 'faq': return [{ ...b, items: b.items.map((i) => ({ ...i, a: texte(i.a) })) }];
      case 'image': {
        const ici = r.images.get(b.url);
        if (ici === null) { r.carnet.noter('image_absente'); return []; }
        return [{ ...b, url: ici ?? b.url, link: b.link ? suivre(b.link, r.vers) : '' }];
      }
      case 'button': {
        if (b.action !== 'url') return [b];
        const a = arriveeDe(b.url, r.vers);
        return [a?.etape && a.tunnel === r.tunnel ? { ...b, action: 'step', step: a.etape, url: '' } : { ...b, url: suivre(b.url, r.vers) }];
      }
      case 'countdown': {
        // Son message de fin est l'adresse de la page à ouvrir (page.ts).
        const a = arriveeDe(b.message, r.vers), la = a?.etape && a.tunnel === r.tunnel ? a.etape : null;
        if (b.message && !la) r.carnet.noter('rebours_fin', b.message);
        return [{ ...b, message: '', ...(la ? { end: 'step' as const, step: la } : {}) }];
      }
      default: return [b];
    }
  });
}
const sans = (blocs: Bloc[], id: string): Bloc[] =>
  blocs.filter((b) => b.id !== id).map((b) => (b.type === 'section' ? { ...b, blocks: sans(b.blocks, id) } : b.type === 'columns' ? { ...b, cols: b.cols.map((c) => sans(c, id)) } : b));

export const unePage = (x: Contexte) => un<EtapeLue>(x, 'step', async (l) => {
  const id = l.local_id, d = l.data, carnet = new Carnet();
  const [etape] = id ? await q<{ funnel_id: string; kind: string; touchee: boolean }>(
    `select funnel_id, kind, draft is not null or exists (select 1 from page_revisions r where r.step_id = s.id and r.saved_by is not null) as touchee from funnel_steps s where id = $1`, [id]) : [];
  // Son tunnel n'a pas pu être créé, ou elle vient d'être supprimée.
  if (!id || !etape) return ranger(q, l, 'skipped');
  // Quelqu'un l'a déjà travaillée ici, pendant que la reprise était arrêtée.
  if (etape.touchee) return ranger(q, l, 'kept');

  if (d.blocks) {
    const [vers, images] = await Promise.all([arrivees(), imagesIci()]);
    // Un bloc laissé de côté pouvait être l'arrivée d'un bouton.
    const tenir = (b: Bloc[]) => { const ids = new Set([...tousLesBlocs(b)].map((x) => x.id)); return raccrocher(b, (id) => (ids.has(id) ? id : null), carnet); };
    let blocks = tenir(replacer(d.blocks, { tunnel: etape.funnel_id, vers, images, carnet }));
    for (let n = 0; n < 50; n++) {
      const r = await enregistrerPage(id, { blocks, style: d.style }, null);
      if (r.ok || !r.bloc) break;
      carnet.noter('element', r.erreur);
      blocks = tenir(sans(blocks, r.bloc));
    }
    if (d.reglages) {
      const { redirect_url: suite, ...reglages } = d.reglages;
      const a = suite ? arriveeDe(suite, vers) : null;
      const apres = (await lireEtapes(etape.funnel_id)).map((e) => e.id);
      // « Puis ouvrir cette page » : quand c'est la suivante du tunnel, l'ordre des étapes le dit déjà.
      const suivante = a?.etape && apres[apres.indexOf(id) + 1] === a.etape;
      await majReglages(id, { ...reglages, ...(suivante ? { after_optin: 'next' as const } : suite ? { redirect_url: suivre(suite, vers) } : {}) });
    }
  } else await q(`insert into page_revisions (step_id, page) select id, page from funnel_steps where id = $1`, [id]);

  if (etape.kind === 'checkout' || etape.kind === 'upsell' || etape.kind === 'downsell') await vendre(id, etape.kind, d, carnet);
  await ranger(q, l, 'done', { notes: carnet.notes() });
});

async function vendre(id: string, genre: Genre, d: EtapeLue, carnet: Carnet): Promise<void> {
  const produits = [d.produit, ...d.options.map((o) => o.produit)].filter((p): p is string => p !== null);
  const prix = await q<PrixConnu & { produit: string }>(
    `select i.parent_id as produit, p.id, i.data->>'plan' as plan, p.currency as devise, i.data ? 'epuise' as epuise from import_items i join prices p on p.id = i.local_id join offers o on o.id = p.offer_id
     where i.kind = 'price' and i.parent_id = any($1::text[]) and p.archived_at is null and o.archived_at is null order by p.position`, [produits]);
  const noms = new Map(await Promise.all(produits.map(async (p) => [p, (await element('product', p))?.name ?? ''] as const)));
  const vente = ceQueVend(genre, d, (p) => prix.filter((x) => x.produit === p), (p) => noms.get(p) ?? '', carnet);
  if (vente && !(await enregistrerPrix(id, vente)).ok) carnet.noter('commande_prix');
}
