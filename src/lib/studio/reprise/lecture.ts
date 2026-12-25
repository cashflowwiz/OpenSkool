// La lecture d'un compte systeme.io : ses listes, page par page, puis le détail de chaque élément. Chaque pas fait une
// demande ou deux, et laisse ce qu'il a lu déjà traduit pour nos tables : l'aperçu montre exactement ce qui sera écrit.
import 'server-only';
import { q, one } from '../../db';
import { normaliserEmail } from '../../securite';
import { adresseSure, tousLesBlocs, type Bloc, type StylePage } from '../tunnels/pages';
import { champsPersonnalises } from '../contacts-outils/champs';
import { A_LIRE, AJOUTER_NOTES, champsDuCompte, element, enfants, poser, prochains, type Contexte, type Element, type Ligne, type Phase, type Sorte } from './base';
import { entier, ErreurSysteme, essayerCle, estObj, ident, introuvable, lire, lireEntier, lireLot, lireTout, lireUn, laListe, objets, ouiNon, passagere, texte, type Obj } from './api';
import { verifier, type Forme } from './formes';
import { codeAjoute, etatDeLaPage, traduirePage, type ReglagesPage } from './page';
import { Carnet, type Note } from './phrases';
import { oublierSupprimes, prevoir } from './prevoir';
import {
  adresseNue, CHAMPS_OFFICE, cleDeChamp, couper, DE_LA_FICHE, etatEmail, genreEtape, idCommunaute, idMembre, messageDe, moyensPerdus, personnel, traduireAcces, traduireAction, traduireCode, traduireCommunaute, traduireContact, traduireCours,
  traduireDeclencheurs, traduireMail, traduireModules, traduireNumerique, traduirePhysique, traduireRythme, type ActionLue, type Champs, type OptionVendue, type RegleLue,
} from './traduire';

const nom = (v: unknown, max = 200): string => couper((texte(v) ?? '').replace(/\s+/g, ' '), max);

// Une page d'une liste ; chaque élément garde son rang. Vrai quand la liste est finie.
async function liste(x: Contexte, chemin: string, forme: Forme, faire: (o: Obj, id: string, rang: number) => Element[], params: Record<string, string> = {}, avant?: (lus: Obj[]) => Promise<void>): Promise<boolean> {
  const l = await lireLot(x.cle, chemin, x.c.apres ?? null, params);
  verifier(x, forme, l.elements);
  await avant?.(l.elements);
  const depart = x.c.rang ?? 0;
  await poser(x.id, l.elements.flatMap((o, i) => { const id = ident(o.id); return id ? faire(o, id, depart + i) : []; }));
  x.c.rang = depart + l.elements.length;
  x.c.apres = l.suite;
  return l.suite === null;
}

// Le détail du prochain élément d'une sorte. Vrai quand il n'en reste plus.
async function detail(x: Contexte, kind: Sorte, faire: (id: string, l: Ligne<Obj>) => Promise<void>): Promise<boolean> {
  const [l] = await prochains<Obj>(x.id, kind, 1, A_LIRE);
  if (!l) return true;
  try { await faire(l.remote_id, l); } catch (e) {
    if (!(e instanceof ErreurSysteme)) throw e;
    // Effacé du compte entre la liste et son détail : il n'y a rien à reprendre.
    if (introuvable(e)) await laisser(kind, l.remote_id, false);
    // Le compte répond, sauf pour celui-là : il est signalé, et on passe au suivant.
    else if (passagere(e) ? (x.c.echecs ?? 0) >= 3 && (await essayerCle(x.cle)) === 'ok' : ![401, 403, 429].includes(e.statut)) await laisser(kind, l.remote_id, true);
    else throw e;
  }
  return false;
}
async function laisser(kind: Sorte, id: string, dire: boolean): Promise<void> {
  await q(`update import_items set state = 'skipped', data = null, notes = $3::jsonb where kind = $1 and remote_id = $2`, [kind, id, JSON.stringify(dire ? [{ c: 'illisible' }] : [])]);
}
/** La lecture finie : ce dont le détail n'a pas pu être lu n'est pas repris, et c'est dit. */
async function finir(x: Contexte): Promise<boolean> {
  await q(`update import_items set state = 'skipped', data = null, notes = '[{"c":"illisible"}]'::jsonb where import_id = $1 and state = 'read' and ${A_LIRE}`, [x.id]);
  await prevoir(x);
  return true;
}

// ── Contacts ────────────────────────────────────────────────────────────────────────────────────────────────
const etiquette = (x: Contexte, o: Obj, id: string, position: number): Element => {
  const name = nom(o.name);
  return { kind: 'tag', id, position, name, data: {}, state: name ? 'read' : 'skipped', notes: name.length > 60 && x.choix.chapters.includes('contacts') ? [{ c: 'etiquette_longue' }] : [] };
};
const etiquettes = (x: Contexte) => liste(x, '/tags', 'tag', (o, id, position) => [etiquette(x, o, id, position)]);

async function champs(x: Contexte): Promise<boolean> {
  const lus = await lireEntier(x.cle, '/contact_fields');
  verifier(x, 'champ', lus);
  await poserChamps(x, lus);
  return true;
}
// Un compte peut donner à un champ d'office son identifiant pour nom : « street_address » se lit « Street address ».
const nomDuChamp = (n: string, slug: string): string => (n && n !== slug ? n : CHAMPS_OFFICE.has(slug) ? slug.replace(/_/g, ' ').replace(/^[a-z]/, (c) => c.toUpperCase()) : slug);
async function poserChamps(x: Contexte, trouves: Obj[]): Promise<void> {
  const [ici, deja] = await Promise.all([champsPersonnalises(), champsDuCompte(x.id)]);
  const prises = new Set([...deja.values()].map((c) => c.cle));
  const lus: Element[] = [];
  for (const [i, f] of trouves.entries()) {
    const slug = texte(f.slug)?.slice(0, 100), label = nomDuChamp(nom(f.fieldName, 80), slug ?? '');
    if (!slug || DE_LA_FICHE.has(slug) || deja.has(slug)) continue;
    // Le même champ existe peut-être déjà ici, sous cette clé ou sous ce nom.
    const meme = ici.find((c) => !prises.has(c.key) && (c.key === cleDeChamp(slug) || c.label.trim().toLowerCase() === label.toLowerCase()));
    let cle = meme?.key ?? cleDeChamp(slug);
    for (let n = 2; prises.has(cle); n++) cle = `${cleDeChamp(slug).slice(0, 37)}_${n}`;
    prises.add(cle);
    lus.push({ kind: 'field', id: slug, position: deja.size + i, name: label, data: { cle, office: CHAMPS_OFFICE.has(slug) } });
  }
  await poser(x.id, lus);
}

async function contacts(x: Contexte): Promise<boolean> {
  let c = await champsDuCompte(x.id);
  return liste(x, '/contacts', 'contact', (o, id, position) => {
    const r = traduireContact(o, c);
    return [{ kind: 'contact', id, position, name: r.nom, data: r.data, notes: r.notes, state: r.data ? 'read' : 'skipped' }];
  }, {}, async (lus) => {
    // Un tag ou un champ rempli que sa propre liste n'a pas donné : la fiche dit son nom.
    const portes = new Map(lus.flatMap((o) => objets(o.tags)).flatMap((t) => { const id = ident(t.id); return id && nom(t.name) ? [[id, t] as const] : []; }));
    const connus = new Set((await q<{ id: string }>(`select remote_id as id from import_items where import_id = $1 and kind = 'tag' and name <> '' and remote_id = any($2::text[])`, [x.id, [...portes.keys()]])).map((r) => r.id));
    await poser(x.id, [...portes].filter(([id]) => !connus.has(id)).map(([id, t]) => etiquette(x, t, id, 1_000_000)));
    const tus = new Map(lus.flatMap((o) => objets(o.fields)).flatMap((f) => { const slug = texte(f.slug); return slug && !c.has(slug) && !DE_LA_FICHE.has(slug) && (texte(f.value) || typeof f.value === 'number') ? [[slug, f] as const] : []; }));
    if (!tus.size) return;
    await poserChamps(x, [...tus.values()]);
    c = await champsDuCompte(x.id);
  });
}

// ── Formations ──────────────────────────────────────────────────────────────────────────────────────────────
const aLire = (kind: Sorte, prefixe = '') => (o: Obj, id: string, position: number): Element[] => [{ kind, id: `${prefixe}${id}`, position, name: nom(o.name), data: { a_lire: true } }];

/** Les modules d'une page du programme : rangés sous leur formation, ou donnés tels quels. */
function lesModules(p: unknown, chemin: string): Obj[] {
  return (estObj(p) && !('items' in p) ? [p] : laListe(p, chemin)).flatMap((i) => {
    if (Array.isArray(i.modules)) return objets(i.modules);
    if (ident(i.id)) return [i];
    throw new ErreurSysteme(0, chemin);
  });
}

const unCours = (x: Contexte) => detail(x, 'course', async (id, l) => {
  const fiche = await lireUn(x.cle, `/school/courses/${id}`), { data, notes } = traduireCours(fiche);
  verifier(x, 'cours', fiche);
  // Le programme arrive par pages de modules : on s'arrête dès qu'une page n'apporte rien de neuf.
  const chemin = `/school/courses/${id}/modules-with-lectures`, modules = new Map<string, ReturnType<typeof traduireModules>[number]>();
  for (let apres: string | null = null, n = 0; n < 50; n++) {
    const p: unknown = await lire(x.cle, chemin, { limit: 100, order: 'asc', ...(apres ? { startingAfter: apres } : {}) }), recus = lesModules(p, chemin);
    verifier(x, 'module', recus);
    const lus = traduireModules(recus).filter((m) => !modules.has(m.id));
    for (const m of lus) modules.set(m.id, m);
    if (!lus.length || !estObj(p) || ouiNon(p.hasMore) !== true) break;
    apres = lus[lus.length - 1].id;
  }
  const tous = [...modules.values()].sort((a, b) => a.position - b.position);
  const delais = tous.flatMap((m) => m.lecons).filter((c) => c.delai).length;
  await poser(x.id, tous.flatMap((m, i): Element[] => [
    { kind: 'module', id: m.id, parent: id, position: i, name: m.title, data: { title: m.title } },
    ...m.lecons.map((c, j): Element => ({ kind: 'lesson', id: c.id, parent: m.id, position: j, name: c.title, data: { title: c.title, course: id }, notes: c.eteinte ? [{ c: 'lecon_eteinte' }] : [] })),
  ]));
  if (data.image) await garder(x, l, [data.image]);
  await poser(x.id, [{ kind: 'course', id, position: l.position, name: data.title, data, notes: [...notes, ...(delais ? [{ c: 'lecon_delai', n: delais } as Note] : [])] }]);
});

const inscriptions = (x: Contexte) => liste(x, '/school/enrollments', 'inscription', (o, id, position) => {
  const a = traduireAcces(o);
  return a ? [{ kind: 'enrollment', id, parent: a.data?.cours ?? null, position, name: a.nom, data: a.data, notes: a.notes, state: a.ouvrir ? 'read' : 'skipped' }] : [];
});

// ── Communautés ─────────────────────────────────────────────────────────────────────────────────────────────
const communautes = (x: Contexte) => liste(x, '/community/communities', 'communaute', (o, id, rang) => {
  const data = traduireCommunaute(o);
  return [
    ...(data.image ? [{ kind: 'image' as const, id: data.image, name: data.image, data: {} }] : []),
    // Après les formations.
    { kind: 'course', id: idCommunaute(id), position: 10_000 + rang, name: data.title, data, notes: [{ c: 'communaute' }] },
  ];
});
const membres = (x: Contexte) => liste(x, '/community/memberships', 'membre', (o, id, position) => {
  const c = estObj(o.community) ? ident(o.community.id) : null, contact = estObj(o.contact) ? ident(o.contact.id) : null;
  return c && contact ? [{ kind: 'enrollment', id: idMembre(id), parent: idCommunaute(c), position, name: '', data: { a_lire: true, contact } }] : [];
});
// D'un membre, l'API ne donne que le numéro de sa fiche. Son adresse vient de ce qui est déjà lu, sinon de la liste des
// contacts, parcourue une fois. Sans adresse valable, il n'y a personne à faire entrer ; les contacts le disent déjà.
async function adresses(x: Contexte): Promise<boolean> {
  const completer = (de: string, avec: unknown[] = []) => q(
    `update import_items m set name = c.email, data = jsonb_build_object('contact', c.id, 'email', c.email, 'status', c.status, 'cours', m.parent_id)
     from (${de}) as c(id, email, status) where m.import_id = $1 and m.kind = 'enrollment' and m.${A_LIRE} and m.data->>'contact' = c.id`, [x.id, ...avec]);
  const manque = () => one(`select 1 from import_items where import_id = $1 and kind = 'enrollment' and ${A_LIRE} limit 1`, [x.id]);
  if (!x.c.apres) {
    await completer(`select distinct on (id) id, email, status from (
      select case when kind = 'contact' then remote_id else data->>'contact' end as id, data->>'email' as email, data->>'status' as status from import_items where import_id = $1 and kind in ('contact','enrollment')) l where email is not null`);
  }
  if (!x.choix.chapters.includes('contacts') && await manque()) {
    const l = await lireLot(x.cle, '/contacts', x.c.apres ?? null);
    verifier(x, 'contact', l.elements);
    const lus = l.elements.flatMap((o) => { const id = ident(o.id), email = normaliserEmail(texte(o.email) ?? ''); return id && email ? [{ id, email, status: etatEmail(o) }] : []; });
    await completer(`select id, email, status from jsonb_to_recordset($2::jsonb) as r(id text, email text, status text)`, [JSON.stringify(lus)]);
    x.c.apres = l.suite;
    if (l.suite !== null) return false;
  }
  await q(`update import_items set state = 'skipped', data = null where import_id = $1 and kind = 'enrollment' and ${A_LIRE}`, [x.id]);
  return true;
}

// Les fichiers déposés dans les formations et les produits : leur adresse est la seule chose que l'API dise d'eux.
const DE_FORMATION = new Set(['membership', 'text_editor', 'digital_product_resource', 'product', 'digital_store', 'file_manager']);
const fichiers = (x: Contexte) => liste(x, '/files', 'fichier', (o, id, position) => {
  const url = adresseSure(o.url), source = texte(o.source) ?? '';
  return url && DE_FORMATION.has(source) ? [{ kind: 'file', id, position, name: nom(o.name) || 'File', data: { url, type: texte(o.type), source }, state: 'skipped' }] : [];
}, { types: 'video,audio,document,image_other' });

// ── Produits ────────────────────────────────────────────────────────────────────────────────────────────────
const unProduit = (x: Contexte) => detail(x, 'product', async (id, l) => {
  const numerique = id.startsWith('d');
  const o = await lireUn(x.cle, `/payment/${numerique ? 'digital' : 'physical'}-products/${id.slice(1)}`);
  verifier(x, numerique ? 'numerique' : 'physique', o);
  const dossiers = numerique ? await q<{ remote_id: string; name: string; data: { url: string } }>(`select remote_id, name, data from import_items where import_id = $1 and kind = 'file' and data ? 'url'`, [x.id]) : [];
  const r = numerique ? traduireNumerique(o, id, new Map(dossiers.map((f) => [f.remote_id, { name: couper(f.name, 120), url: f.data.url }]))) : traduirePhysique(o, id);
  // Une offre de marque blanche vend des comptes systeme.io : il n'y a rien à en faire ici.
  if (o.source === 'Whitelabel') return laisser('product', id, false);
  await poser(x.id, r.prix.map((p, i) => ({ kind: 'price', id: p.id, parent: id, position: i, name: p.nom, data: { ...p.data, plan: p.plan }, notes: p.notes, state: p.data ? 'read' : 'skipped' })));
  await poser(x.id, [{ kind: 'product', id, position: l.position, name: r.data.name, data: r.data, notes: r.notes }]);
});

// L'image d'un produit : sa fiche n'en donne que le numéro, et la liste des fichiers son adresse. Elle n'est parcourue que si
// un produit à créer en a une, et jusqu'à la dernière trouvée.
async function imagesDesProduits(x: Contexte): Promise<boolean> {
  if (!x.c.apres) await oublierSupprimes();
  const SANS = `import_id = $1 and kind = 'product' and state = 'read' and local_id is null and data->>'photo' is not null and data->>'image' is null`;
  const sans = await q<{ id: string; photo: string }>(`select remote_id as id, data->>'photo' as photo from import_items where ${SANS}`, [x.id]);
  if (!sans.length) return true;
  const l = await lireLot(x.cle, '/files', x.c.apres ?? null, { types: 'image,image_other' });
  verifier(x, 'fichier', l.elements);
  const adresses = new Map(l.elements.flatMap((o) => { const id = ident(o.id), url = adresseSure(o.url); return id && url ? [[id, url] as const] : []; }));
  const vues = sans.flatMap((p) => { const url = adresses.get(p.photo); return url ? [{ id: p.id, url }] : []; });
  await q(`update import_items i set data = jsonb_set(i.data, '{image}', to_jsonb(v.url)) from jsonb_to_recordset($2::jsonb) as v(id text, url text) where i.import_id = $1 and i.kind = 'product' and i.remote_id = v.id`, [x.id, JSON.stringify(vues)]);
  await poser(x.id, vues.map(({ url }) => ({ kind: 'image', id: url, name: url, data: {} })));
  x.c.apres = l.suite;
  if (l.suite !== null && vues.length < sans.length) return false;
  await q(`update import_items set notes = ${AJOUTER_NOTES('$2')} where ${SANS}`, [x.id, JSON.stringify([{ c: 'produit_image' }])]);
  return true;
}

// Un prix que ne porte aucun produit n'est en vente nulle part : il n'est que signalé. Celui d'un produit physique en a toujours un ;
// quand ce produit a des tailles, ce sont leurs prix qui se vendent, pas le sien.
const prixSeuls = async (x: Contexte): Promise<boolean> => {
  const connus = new Set((await q<{ plan: string }>(`select data->>'plan' as plan from import_items where import_id = $1 and kind = 'price'`, [x.id])).map((r) => r.plan));
  return liste(x, '/payment/price-plans', 'prix', (o, id, position) => (connus.has(id) || o.category === 'whitelabel' || o.category === 'physical' ? [] : [{
    kind: 'price', id: `seul-${id}`, position, name: nom(o.name) || nom(o.innerName), data: {}, state: 'skipped', notes: [{ c: 'prix_detache', v: nom(o.name) || nom(o.innerName) }],
  }]));
};

const codes = (x: Contexte) => liste(x, '/payment/coupons', 'code', (o, id, position) => {
  const r = traduireCode(o);
  return [{ kind: 'coupon', id, position, name: r.nom, data: r.data, notes: r.notes, state: r.data ? 'read' : 'skipped' }];
});

// ── Tunnels ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface EtapeLue {
  type: string; url: string | null; blocks: Bloc[] | null; style: StylePage | null; reglages: ReglagesPage | null;
  /** Le produit vendu, les prix montrés sur le bon de commande, les produits ajoutés en option, les codes acceptés. */
  produit: string | null; prix: string[]; options: OptionVendue[]; codes: string[];
}
const unTunnel = (x: Contexte) => detail(x, 'funnel', async (id, l) => {
  const etapes = (await lireTout(x.cle, `/funnels/${id}/steps`)).sort((a, b) => (entier(a.position) ?? 0) - (entier(b.position) ?? 0));
  verifier(x, 'etape', etapes);
  await poser(x.id, etapes.flatMap((e, i) => {
    const eid = ident(e.id);
    return eid ? [{ kind: 'step' as const, id: eid, parent: id, position: i, name: nom(e.name, 120) || 'Untitled step', data: { a_lire: true, type: texte(e.type) ?? 'unknown', url: texte(e.url), offre: ident(e.offerId) } }] : [];
  }));
  await poser(x.id, [{ kind: 'funnel', id, position: l.position, name: nom(l.name, 120) || 'Untitled funnel', data: { types: etapes.map((e) => texte(e.type) ?? 'unknown') }, notes: l.data.eteint ? [{ c: 'tunnel_eteint' }] : [] }]);
});

const produitDe = (o: Obj): string | null => { const n = ident(o.digitalProductId), p = ident(o.physicalProductId); return n ? `d${n}` : p ? `p${p}` : null; };

/** La page d'une étape, telle que la voient ses visiteurs. Une page éteinte, ou celle qu'on n'ouvre qu'après un achat, les envoie
 *  ailleurs, au bon de commande par exemple : l'aperçu que donne leur tableau de bord la montre quand même. Il ne passe
 *  qu'en second, parce qu'il montre aussi ce qui n'est pas publié. Chaque page porte le numéro de son étape : celle d'une
 *  autre étape du compte ne prend pas sa place, ni celle qui n'en porte aucun. */
async function pageDe(x: Contexte, id: string, adresse: string): Promise<{ etat: Obj; code: boolean } | null> {
  const apercu = new URL(adresse);
  apercu.searchParams.set('preview', 'actual');
  for (const u of [adresse, apercu.toString()]) {
    const html = await x.env.page(u), etat = html ? etatDeLaPage(html) : null;
    const de = etat && estObj(etat.management) ? ident(etat.management.funnelStepId) : null;
    if (etat && de && (de === id || !(await element('step', de)))) return { etat, code: codeAjoute(html!) };
  }
  return null;
}

const uneEtape = (x: Contexte) => detail(x, 'step', async (id, l) => {
  const d = l.data as { type: string; url: string | null; offre: string | null };
  const carnet = new Carnet(), genre = genreEtape(d.type);
  if (d.type === 'webinar_session') carnet.noter('page_type');
  const e: EtapeLue = { type: d.type, url: d.url, blocks: null, style: null, reglages: null, produit: null, prix: [], options: [], codes: [] }, options = new Map<string, OptionVendue>();

  // Ce que l'étape vend. Une offre effacée laisse l'étape sans prix.
  const lireOffre = async (n: string): Promise<Obj | null> => {
    const o = await lireUn(x.cle, `/payment/offers/${n}`).catch((err: unknown) => { if (introuvable(err)) return null; throw err; });
    if (o) verifier(x, 'offre', o);
    return o;
  };
  const offre = d.offre ? await lireOffre(d.offre) : null;
  if (offre) {
    e.produit = produitDe(offre);
    e.codes = (Array.isArray(offre.coupons) ? offre.coupons : []).map(ident).filter((v): v is string => v !== null);
    if ((entier(offre.saleLimit) ?? 0) > 0) carnet.noter('limite_vente', String(offre.saleLimit));
    const moyens = genre === 'checkout' && estObj(offre.saleSettings) ? moyensPerdus(offre.saleSettings.paymentMethods) : [];
    if (moyens.length) carnet.noter('commande_moyens', moyens.join(', '));
    const ajouts = (Array.isArray(offre.bumps) ? offre.bumps : []).map(ident).filter((v): v is string => v !== null);
    ajouts.slice(10).forEach(() => carnet.noter('ajout_perdu'));
    for (const b of ajouts.slice(0, 10)) {
      const o = await lireOffre(b), p = o && produitDe(o);
      if (p) options.set(b, { produit: p, prix: null }); else carnet.noter('ajout_perdu');
    }
  }

  // Sa page, telle que la voit un visiteur.
  const adresse = adresseSure(d.url?.replace(/^http:\/\//i, 'https://'));
  const page = adresse && d.type !== 'webinar_session' ? await pageDe(x, id, adresse) : null;
  if (page) {
    const c = await champsDuCompte(x.id), soeurs = l.parent_id ? await enfants<{ url?: string } | null>(x.id, 'step', l.parent_id) : [];
    const autres = new Set(soeurs.flatMap((s) => (s.remote_id !== id && adresseNue(s.data?.url)) || []));
    const p = traduirePage(page.etat, { genre, champs: new Map([...c].map(([slug, v]) => [slug, `custom:${v.cle}`])), personnel: (t) => personnel(t, c), duTunnel: (u) => autres.has(adresseNue(u) ?? ''), adresse: adresse ?? undefined });
    carnet.ajouter(p.notes);
    if (page.code) carnet.noter('code');
    Object.assign(e, { blocks: p.blocks, style: p.style, reglages: p.reglages, prix: p.prix });
    const images = imagesDe(p.blocks), vue = p.option && (p.option.offre ? options.get(p.option.offre) : options.values().next().value);
    for (const [id, o] of options) o.prix = p.prixOptions.get(id) ?? null;
    if (p.option && vue) {
      Object.assign(vue, { titre: p.option.titre, texte: p.option.texte });
      // La fiche d'un produit numérique n'a pas d'image : celle que sa page montrait devient la sienne.
      if (p.option.image && (await q(
        `update import_items set data = jsonb_set(data, '{image}', to_jsonb($3::text)) where import_id = $1 and kind = 'product' and remote_id = $2 and state = 'read' and local_id is null
         and data->>'photo' is null and data->>'image' is null returning 1`, [x.id, vue.produit, p.option.image])).length) images.push(p.option.image);
    }
    await garder(x, l, images);
  } else if (d.type !== 'webinar_session') carnet.noter('page_illisible', d.url ?? undefined);
  e.options = [...options.values()];
  await poser(x.id, [{ kind: 'step', id, parent: l.parent_id, position: l.position, name: l.name, data: e, notes: carnet.notes() }]);
});

/** Les images à copier pour un élément, s'il n'est pas déjà ici ; la même, montrée dix fois, n'est copiée qu'une fois. */
async function garder(x: Contexte, l: Ligne<Obj>, urls: string[]): Promise<void> {
  if (!l.local_id || l.kind === 'step') await poser(x.id, urls.map((url) => ({ kind: 'image', id: url, name: url, data: {} })));
}
function imagesDe(blocs: Bloc[]): string[] {
  const s = new Set<string>();
  for (const b of tousLesBlocs(blocs)) {
    if (b.type === 'image' && b.url) s.add(b.url);
    if (b.type === 'text') imagesDuTexte(b.md).forEach((u) => s.add(u));
    if (b.type === 'faq') b.items.forEach((i) => imagesDuTexte(i.a).forEach((u) => s.add(u)));
  }
  return [...s].filter((u) => u.startsWith('https://'));
}
const imagesDuTexte = (md: string): string[] => [...md.matchAll(/!\[[^\]]*\]\((https:\/\/[^\s)]+)\)/g)].map((m) => m[1]);

// ── E-mails ─────────────────────────────────────────────────────────────────────────────────────────────────
const uneCampagne = (x: Contexte) => detail(x, 'campaign', async (id, l) => {
  const etapes = await lireEntier(x.cle, `/mailing/campaigns/${id}/steps`);
  verifier(x, 'mailListe', etapes);
  await poser(x.id, etapes.flatMap((e, i) => {
    const eid = ident(e.id), s = estObj(e.state) ? e.state : {};
    return eid ? [{ kind: 'mail' as const, id: eid, parent: id, position: entier(s.position) ?? i, name: estObj(e.content) ? nom(e.content.subject) : '', data: { a_lire: true } }] : [];
  }));
  await poser(x.id, [{ kind: 'campaign', id, position: l.position, name: nom(l.name, 120) || 'Untitled campaign', data: {} }]);
});

const unMail = (x: Contexte) => detail(x, 'mail', async (id, l) => {
  const o = await lireUn(x.cle, `/mailing/campaign-steps/${id}`);
  verifier(x, 'mail', o);
  const m = traduireMail(o.content, await champsDuCompte(x.id)), s = estObj(o.state) ? o.state : {}, { rythme, clair } = traduireRythme(o.activation);
  await garder(x, l, imagesDuTexte(m.data.body_md));
  // Une étape éteinte là-bas, vide, dont un champ n'existe pas ici ou dont le moment ne se lit pas naît éteinte.
  await poser(x.id, [{ kind: 'mail', id, parent: l.parent_id, position: entier(s.position) ?? l.position, name: m.data.subject, notes: clair ? m.notes : [{ c: 'mail_moment' }, ...m.notes], data: { ...m.data, ...rythme, active: ouiNon(s.isActive) === true && m.pret && clair, apres: estObj(o.activation) ? ident(o.activation.afterStepId) : null } }]);
});

const lettres = (x: Contexte) => liste(x, '/mailing/newsletters', 'lettreListe', (o, id, position) => {
  const sujet = estObj(o.content) ? nom(o.content.subject) : '';
  return estObj(o.state) && ouiNon(o.state.isSent) ? [{ kind: 'newsletter', id, position, name: sujet, data: {}, state: 'skipped', notes: [{ c: 'mail_envoye' }] }] : [{ kind: 'newsletter', id, position, name: sujet, data: { a_lire: true } }];
});
const uneLettre = (x: Contexte) => detail(x, 'newsletter', async (id, l) => {
  const o = await lireUn(x.cle, `/mailing/newsletters/${id}`);
  verifier(x, 'lettre', o);
  const m = traduireMail(o.content, await champsDuCompte(x.id));
  // Un tag illisible garde sa place : l'aperçu dira que le public n'est pas complet (prevoir.ts).
  const vers = async (quoi: string) => { const lus = await lireTout(x.cle, `/mailing/newsletters/${id}/${quoi}-tags`); verifier(x, 'public', lus); return lus.map((t) => ident(t.id) ?? '?'); };
  const data = { ...m.data, inclure: await vers('included'), exclure: await vers('excluded') };
  // Prévue là-bas, elle partira de là-bas : ici, ce n'est qu'un brouillon.
  const prevue = await lire(x.cle, `/mailing/newsletters/${id}/schedule`).catch((e: unknown) => { if (introuvable(e)) return null; throw e; });
  if (estObj(prevue)) verifier(x, 'date', prevue);
  const notes: Note[] = estObj(prevue) && texte(prevue.scheduledAt) ? [{ c: 'mail_prevu' }, ...m.notes] : m.notes;
  await garder(x, l, imagesDuTexte(m.data.body_md));
  await poser(x.id, [{ kind: 'newsletter', id, position: l.position, name: m.data.subject, data, notes }]);
});

// ── Règles ──────────────────────────────────────────────────────────────────────────────────────────────────
const uneRegle = (x: Contexte) => detail(x, 'rule', async (id, l) => {
  const o = await lireUn(x.cle, `/automation/rules/${id}`);
  verifier(x, 'regle', o);
  const carnet = new Carnet(), c: Champs = await champsDuCompte(x.id);
  const actions: ActionLue[] = [];
  for (const a of objets(o.actions)) {
    const ou = messageDe(a);
    const message = ou ? await lireUn(x.cle, ou).catch((e: unknown) => { if (introuvable(e)) return null; throw e; }) : null;
    if (message && a.type !== 'send_sms') verifier(x, 'message', message);
    const lue = traduireAction(a, message, c, carnet);
    if (lue) { actions.push(lue); if (lue.type === 'send_email') await garder(x, l, imagesDuTexte(lue.body_md)); }
  }
  const data: RegleLue = { declencheurs: traduireDeclencheurs(o.triggers, carnet), actions };
  if (estObj(o.state) && ouiNon(o.state.isActive) === false) carnet.noter('regle_eteinte');
  await poser(x.id, [{ kind: 'rule', id, position: l.position, name: '', data, notes: carnet.notes() }]);
});

// ── L'ordre ─────────────────────────────────────────────────────────────────────────────────────────────────
export const LECTURE: Phase[] = [
  { nom: 'tags', pour: ['contacts', 'products', 'funnels', 'emails', 'rules'], pas: etiquettes },
  { nom: 'fields', pour: ['contacts', 'funnels', 'emails', 'rules'], pas: champs },
  { nom: 'contacts', pour: ['contacts'], pas: contacts },
  { nom: 'courses', pour: ['courses'], pas: (x) => liste(x, '/school/courses', 'coursListe', aLire('course')) },
  { nom: 'courses', pour: ['courses'], pas: unCours },
  { nom: 'enrollments', pour: ['courses'], pas: inscriptions },
  { nom: 'communities', pour: ['courses'], pas: communautes },
  { nom: 'members', pour: ['courses'], pas: membres },
  { nom: 'members', pour: ['courses'], pas: adresses },
  { nom: 'files', pour: ['courses', 'products'], pas: fichiers },
  { nom: 'products', pour: ['products'], pas: (x) => liste(x, '/payment/digital-products', 'produit', aLire('product', 'd')) },
  { nom: 'products', pour: ['products'], pas: (x) => liste(x, '/payment/physical-products', 'produit', aLire('product', 'p')) },
  { nom: 'products', pour: ['products'], pas: unProduit },
  { nom: 'images', pour: ['products'], pas: imagesDesProduits },
  { nom: 'products', pour: ['products'], pas: prixSeuls },
  { nom: 'coupons', pour: ['products'], pas: codes },
  { nom: 'funnels', pour: ['funnels'], pas: (x) => liste(x, '/funnels', 'tunnel', (o, id, position) => [{ kind: 'funnel', id, position, name: nom(o.name), data: { a_lire: true, eteint: ouiNon(o.isActive) === false } }]) },
  { nom: 'funnels', pour: ['funnels'], pas: unTunnel },
  { nom: 'pages', pour: ['funnels'], pas: uneEtape },
  { nom: 'campaigns', pour: ['emails'], pas: (x) => liste(x, '/mailing/campaigns', 'campagne', aLire('campaign')) },
  { nom: 'campaigns', pour: ['emails'], pas: uneCampagne },
  { nom: 'campaigns', pour: ['emails'], pas: unMail },
  { nom: 'newsletters', pour: ['emails'], pas: lettres },
  { nom: 'newsletters', pour: ['emails'], pas: uneLettre },
  { nom: 'rules', pour: ['rules'], pas: (x) => liste(x, '/automation/rules', 'regleListe', aLire('rule')) },
  { nom: 'rules', pour: ['rules'], pas: uneRegle },
  { nom: 'end', pour: null, pas: finir },
];
