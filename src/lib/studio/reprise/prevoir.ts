// La fin de la lecture : ce qui arrivera, vu d'avance. Ce que l'écriture laisserait de côté l'est dès maintenant, et ce qui
// manquera à une offre, une page ou une règle se dit avant le oui : l'aperçu annonce ce qui sera vraiment là. L'écriture
// garde ses propres contrôles, parce qu'entre les deux quelqu'un peut avoir supprimé quelque chose ici.
import 'server-only';
import { q } from '../../db';
import type { Choix } from '../automatisations/modele';
import { AJOUTER_NOTES, DEJA_LA, enJson, type Contexte, type Ligne, type Sorte } from './base';
import { monter, nommer, sansRien, type Trouver } from './regles';
import { Carnet, type Note } from './phrases';
import { ceQueVend, estCommunaute, genreEtape, type CodeLu, type CoursLu, type OptionVendue, type PrixConnu, type ProduitLu, type RegleLue } from './traduire';

// Où vit ici chaque élément entier. Supprimé ici, il revient avec toutes ses parties ; une partie supprimée seule, non.
const ENTIERS: [Sorte, string][] = [['tag', 'tags t'], ['course', 'products t'], ['product', 'offers t'], ['coupon', 'coupons t'], ['funnel', 'funnels t'], ['campaign', 'sequences t where t.archived_at is null'], ['newsletter', 'broadcasts t'], ['rule', 'automations t']];
const PARTIES: [Sorte, Sorte][] = [['module', 'course'], ['lesson', 'module'], ['enrollment', 'course'], ['price', 'product'], ['step', 'funnel'], ['mail', 'campaign']];
/** Après elle, un lien vers ici veut dire « déjà là ». */
export async function oublierSupprimes(): Promise<void> {
  for (const [kind, table] of ENTIERS) await q(`update import_items set local_id = null where kind = $1 and local_id is not null and local_id not in (select t.id from ${table})`, [kind]);
  for (const [partie, entier] of PARTIES) {
    await q(`update import_items i set local_id = null, applied = null from import_items p where i.kind = $1 and (i.local_id is not null or i.applied is not null) and p.kind = $2 and p.remote_id = i.parent_id and p.local_id is null`, [partie, entier]);
  }
}

const laisser = (notes: string) => `state = 'skipped', data = null, notes = ${notes}`;
const EFFACE = `select 1 from import_items c where c.kind = 'contact' and c.local_id is not null and not exists (select 1 from contacts k where k.id = c.local_id and k.deleted_at is null)`;

export async function prevoir(x: Contexte): Promise<void> {
  await oublierSupprimes();
  // Ce qui est déjà là ne sera pas touché : il n'y a rien de neuf à y vérifier. Une règle y a son nom.
  await q(`update import_items i set notes = '[]' where i.import_id = $1 and i.state = 'read' and ${DEJA_LA}`, [x.id]);
  await q(`update import_items i set name = a.name from automations a where i.import_id = $1 and i.kind = 'rule' and a.id = i.local_id`, [x.id]);

  // Les personnes effacées ici ne reviennent pas, et on n'entre pas dans une formation qui n'est pas là.
  await q(`update import_items i set ${laisser(`'[{"c":"contact_efface"}]'`)} where i.import_id = $1 and i.state = 'read' and i.kind = 'contact' and exists (${EFFACE} and c.remote_id = i.remote_id)`, [x.id]);
  await q(`update import_items i set ${laisser(`'[{"c":"contact_efface"}]'`)} where i.import_id = $1 and i.state = 'read' and i.kind = 'enrollment' and i.applied is null and exists (${EFFACE} and c.remote_id = i.data->>'contact')`, [x.id]);
  await q(`update import_items i set ${laisser(`jsonb_build_array(jsonb_build_object('c', 'acces_sans_cours', 'v', i.name))`)} where i.import_id = $1 and i.state = 'read' and i.kind = 'enrollment' and i.applied is null
             and not exists (select 1 from import_items c where c.kind = 'course' and c.remote_id = i.parent_id and (c.local_id is not null or (c.import_id = $1 and c.state = 'read')))`, [x.id]);
  await q(`update import_items l set ${laisser(`'[]'`)} from import_items m where l.import_id = $1 and l.state = 'read' and l.kind = 'lesson' and l.local_id is null
             and m.kind = 'module' and m.remote_id = l.parent_id and m.local_id is not null and not exists (select 1 from sections s where s.id = m.local_id)`, [x.id]);

  // Les champs qui servent : tous ceux que la personne a créés, et ceux d'office qu'un contact, un formulaire ou un e-mail
  // remplit. Un champ jamais rempli n'encombre pas les fiches.
  await q(
    `with servis as (
       select distinct k from import_items i, jsonb_object_keys(i.data->'fields') k where i.import_id = $1 and i.kind = 'contact' and i.state = 'read'
       union select distinct m[1] from import_items i, regexp_matches(i.data::text, '(?:custom:|\\{\\{)([a-z][a-z0-9_]{0,39})(?:"|\\}\\}|\\|)', 'g') m
         where i.import_id = $1 and i.kind in ('step','mail','newsletter','rule') and i.state = 'read')
     update import_items i set state = 'skipped' where i.import_id = $1 and i.kind = 'field' and i.state = 'read'
       and i.data->>'cle' not in (select k from servis) and not ($2::boolean and i.data->>'office' = 'false')`, [x.id, x.choix.chapters.includes('contacts')]);

  const la = await presents(x.id);
  const noter = (l: { kind: Sorte; remote_id: string }, notes: Note[], o: { laisser?: boolean; name?: string } = {}) => (!notes.length && o.name === undefined ? null : q(
    `update import_items set notes = ${AJOUTER_NOTES('$3')}, name = coalesce($4, name), state = case when $5::boolean then 'skipped' else state end where kind = $1 and remote_id = $2`,
    [l.kind, l.remote_id, enJson(notes), o.name ?? null, o.laisser ?? false]));
  const neufs = <T>(kind: Sorte, data = 'data') => q<Ligne<T>>(`select kind, remote_id, name, notes, ${data} as data from import_items i where import_id = $1 and kind = $2 and state = 'read' and not (${DEJA_LA}) order by position`, [x.id, kind]);

  // La page qui vend chaque formation.
  for (const c of await neufs<CoursLu>('course')) if (c.data.vente && !la.ids.has(`step:${c.data.vente}`)) await noter(c, [{ c: 'cours_vente' }]);

  // Les offres, leurs codes, et ce que vend chaque page.
  for (const p of await neufs<ProduitLu>('product')) {
    const carnet = new Carnet();
    for (const c of p.data.cours) if (!la.ids.has(`course:${c}`)) carnet.noter(estCommunaute(c) ? 'produit_communaute' : 'produit_cours', la.noms.get(`course:${c}`));
    for (const t of p.data.tags) if (!la.ids.has(`tag:${t}`)) carnet.noter('produit_tag', la.noms.get(`tag:${t}`));
    await noter(p, carnet.notes());
  }
  const etapes = await neufs<{ type: string; produit: string | null; prix: string[]; options: OptionVendue[]; codes: string[] }>('step', `jsonb_build_object('type', data->'type', 'produit', data->'produit', 'prix', data->'prix', 'options', data->'options', 'codes', data->'codes')`);
  const prix = await prixAVenir(x.id), acceptes = new Set<string>();
  for (const e of etapes) {
    const carnet = new Carnet(), genre = genreEtape(e.data.type);
    if (la.ids.has(`product:${e.data.produit}`)) e.data.codes.forEach((c) => acceptes.add(c));
    if (genre === 'checkout' || genre === 'upsell' || genre === 'downsell') ceQueVend(genre, e.data, (p) => prix.get(p) ?? [], (p) => la.noms.get(`product:${p}`) ?? '', carnet);
    await noter(e, carnet.notes());
  }
  const codes = await neufs<CodeLu>('coupon'), pris = new Set((await q<{ code: string }>(`select code from coupons where code = any($1::text[])`, [codes.map((c) => c.data.code)])).map((c) => c.code));
  for (const c of codes) {
    if (pris.has(c.data.code)) await noter(c, [{ c: 'code_deja', v: c.data.code }], { laisser: true });
    else if (c.data.actif && !acceptes.has(c.remote_id)) await noter(c, [{ c: 'code_detache', v: c.data.code }]);
    pris.add(c.data.code);
  }

  // Une newsletter sans l'un de ses tags partirait à d'autres personnes que là-bas.
  for (const l of await neufs<{ inclure: string[]; exclure: string[] }>('newsletter', `jsonb_build_object('inclure', data->'inclure', 'exclure', data->'exclure')`)) if ([...l.data.inclure, ...l.data.exclure].some((t) => !la.ids.has(`tag:${t}`))) await noter(l, [{ c: 'mail_public' }]);

  // Les règles : leur nom, ce qui leur manquera, et celles dont il ne resterait rien.
  const regles = await neufs<RegleLue>('rule');
  if (!regles.length) return;
  const vend = new Map((await q<{ id: string; produit: string }>(`select remote_id as id, data->>'produit' as produit from import_items where kind = 'step' and data->>'produit' is not null`)).map((e) => [e.id, e.produit]));
  const trouver: Trouver = async (c) => {
    const [quoi, id] = c.quoi === 'vente' ? ['product', vend.get(c.id)] : [c.quoi, c.id];
    return id && la.ids.has(`${quoi}:${id}`) ? { id } : null;
  };
  for (const r of regles) {
    const carnet = new Carnet(), fil = await monter(r.data, trouver, carnet), notes = [...r.notes, ...carnet.notes()];
    const vide = !fil.triggers.length || !fil.steps.length;
    await noter(r, vide ? sansRien(notes) : carnet.notes(), { laisser: vide, name: nommer(fil, la.choix, notes) });
  }
}

// Ce qui est déjà ici ou arrivera avec ce passage, par genre et identifiant de là-bas, et les noms de tout le reste.
async function presents(id: string): Promise<{ ids: Set<string>; noms: Map<string, string>; choix: Choix }> {
  const lus = await q<{ kind: Sorte; id: string; name: string; parent: string | null; la: boolean }>(
    `select i.kind, i.remote_id as id, i.name, i.parent_id as parent, case when i.local_id is null then i.import_id = $1 and i.state = 'read'
       when i.kind = 'lesson' then exists (select 1 from lessons t where t.id = i.local_id) when i.kind = 'step' then exists (select 1 from funnel_steps t where t.id = i.local_id) else true end as la
     from import_items i where i.kind in ('tag','course','lesson','product','funnel','step','campaign') order by i.position`, [id]);
  const de = (k: Sorte) => lus.filter((l) => l.kind === k);
  return {
    ids: new Set(lus.filter((l) => l.la).map((l) => `${l.kind}:${l.id}`)), noms: new Map(lus.map((l) => [`${l.kind}:${l.id}`, l.name])),
    choix: {
      tags: de('tag'), offres: de('product').map((l) => ({ ...l, archive: false })), cours: de('course').map((l) => ({ id: l.id, title: l.name })), lecons: de('lesson').map((l) => ({ id: l.id, title: l.name, course_id: '' })),
      sequences: de('campaign'), tunnels: de('funnel'), pages: de('step').map((l) => ({ ...l, funnel_id: l.parent ?? '' })), champs: [], automatisations: [], manque: { email: null, sms: null },
    },
  };
}

// Les prix que chaque produit aura ici, dans l'ordre où ils s'y rangeront.
async function prixAVenir(id: string): Promise<Map<string, PrixConnu[]>> {
  const lus = await q<PrixConnu & { produit: string }>(
    `select i.parent_id as produit, i.remote_id as id, i.data->>'plan' as plan, coalesce(p.currency, i.data->>'currency') as devise, i.data ? 'epuise' as epuise from import_items i left join prices p on p.id = i.local_id left join offers o on o.id = p.offer_id
     where i.kind = 'price' and case when i.local_id is null then i.import_id = $1 and i.state = 'read' else p.archived_at is null and o.archived_at is null and p.id is not null end order by p.position nulls last, i.position`, [id]);
  const r = new Map<string, PrixConnu[]>();
  for (const { produit, ...p } of lus) r.set(produit, [...(r.get(produit) ?? []), p]);
  return r;
}
