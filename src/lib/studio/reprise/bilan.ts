// Ce que la personne lit : l'aperçu avant son oui, l'avancement, puis ce qui est là et ce qui n'a pas suivi.
import 'server-only';
import { q, one } from '../../db';
import { DEJA_LA, type Sorte } from './base';
import type { Passage } from './moteur';
import { direEcarts } from './formes';
import { LISTE_CHAPITRES, LISTES, PARTIES, phrase, type Chapitre } from './phrases';

/** Un genre d'élément en clair : au singulier, au pluriel, et l'endroit d'ici où le retrouver. Une communauté et ses membres
 *  s'écrivent comme une formation et ses élèves (traduire.ts), mais se comptent à part. */
type Dite = Sorte | 'community' | 'member';
const SORTES_DITES: Partial<Record<Dite, { chapitre: Chapitre; un: string; des: string; ou: string }>> = {
  contact: { chapitre: 'contacts', un: 'contact', des: 'contacts', ou: '/studio/contacts' },
  tag: { chapitre: 'contacts', un: 'tag', des: 'tags', ou: '/studio/contacts?onglet=tags' },
  field: { chapitre: 'contacts', un: 'contact field', des: 'contact fields', ou: '/studio/reglages?onglet=fields' },
  course: { chapitre: 'courses', un: 'course', des: 'courses', ou: '/admin?onglet=contenu' },
  module: { chapitre: 'courses', un: 'module', des: 'modules', ou: '/admin?onglet=contenu' },
  lesson: { chapitre: 'courses', un: 'lesson title', des: 'lesson titles', ou: '/admin?onglet=contenu' },
  enrollment: { chapitre: 'courses', un: 'enrollment', des: 'enrollments', ou: '/admin?onglet=abonnes' },
  community: { chapitre: 'courses', un: 'community', des: 'communities', ou: '/admin?onglet=contenu' },
  member: { chapitre: 'courses', un: 'community member', des: 'community members', ou: '/admin?onglet=abonnes' },
  product: { chapitre: 'products', un: 'product', des: 'products', ou: '/studio/offres' },
  price: { chapitre: 'products', un: 'price', des: 'prices', ou: '/studio/offres' },
  coupon: { chapitre: 'products', un: 'coupon code', des: 'coupon codes', ou: '/studio/offres?onglet=coupons' },
  funnel: { chapitre: 'funnels', un: 'funnel', des: 'funnels', ou: '/studio/tunnels' },
  step: { chapitre: 'funnels', un: 'page', des: 'pages', ou: '/studio/tunnels' },
  campaign: { chapitre: 'emails', un: 'campaign', des: 'campaigns', ou: '/studio/emails?onglet=sequences' },
  mail: { chapitre: 'emails', un: 'campaign email', des: 'campaign emails', ou: '/studio/emails?onglet=sequences' },
  newsletter: { chapitre: 'emails', un: 'newsletter', des: 'newsletters', ou: '/studio/emails' },
  rule: { chapitre: 'rules', un: 'automation rule', des: 'automation rules', ou: '/studio/automatisations' },
};

export interface LigneBilan { sorte: Dite; nom: string; ou: string; /** Dans le compte. */ lus: number; crees: number; deja: number; laisses: number; restants: number }
export interface Manque { code: string; titre: string; aide: string; n: number; details: { texte: string; lien: string | null }[] }
export interface Fichier { nom: string; url: string }
export interface Bilan {
  /** `refuse` : une de ses listes n'a pas pu être lue. */
  chapitres: { chapitre: Chapitre; lignes: LigneBilan[]; refuse: boolean }[];
  manques: { chapitre: Chapitre; manques: Manque[] }[];
  /** Ce que systeme.io n'a pas voulu montrer avec cette clé. */
  refus: string[];
  /** Ce qu'il a dit d'une façon que sa documentation n'annonce pas. */
  ecarts: string[];
  fichiers: Fichier[];
  /** Ceux qui dépassent la liste. */
  autresFichiers: number;
}

// Un élément laissé de côté sans rien à en dire n'existe plus là-bas, ou n'a jamais servi (un champ d'office vide).
const COMPTE = `not (i.state = 'skipped' and i.notes = '[]'::jsonb)`;

async function lignes(p: Passage): Promise<LigneBilan[]> {
  // Avant l'écriture, ce qui est déjà là se reconnaît à son lien d'un passage précédent, ou à son adresse, son nom ou sa clé.
  const r = await q<{ kind: Dite; lus: number; crees: number; deja: number; laisses: number; restants: number }>(
    `select case when i.kind = 'course' and i.remote_id like 'c%' then 'community' when i.kind = 'enrollment' and i.remote_id like 'm%' then 'member' else i.kind end as kind, count(*)::int as lus, count(*) filter (where i.state = 'done')::int as crees, count(*) filter (where i.state = 'skipped')::int as laisses,
       count(*) filter (where i.state = 'kept' or (i.state = 'read' and case i.kind
         when 'contact' then i.local_id is not null or exists (select 1 from contacts c where c.email = i.data->>'email' and c.deleted_at is null)
         when 'tag' then i.local_id is not null or exists (select 1 from tags t where lower(t.name) = lower(trim(left(i.name, 60))))
         when 'field' then exists (select 1 from contact_fields f where f.key = i.data->>'cle') else ${DEJA_LA} end))::int as deja,
       count(*) filter (where i.state = 'read')::int as restants
     from import_items i where i.import_id = $1 and ${COMPTE} group by 1`, [p.id]);
  return r.flatMap((l) => { const s = SORTES_DITES[l.kind]; return s ? [{ sorte: l.kind, nom: l.lus === 1 ? s.un : s.des, ou: s.ou, lus: l.lus, crees: l.crees, deja: l.deja, laisses: l.laisses, restants: l.restants }] : []; });
}

const PARENT = `case i.kind when 'step' then 'funnel' when 'price' then 'product' when 'mail' then 'campaign' when 'lesson' then 'module' end`;
const PAR_CODE = 100;
interface Detail { kind: Sorte; name: string; ici: string | null; parent: string | null; parent_ici: string | null; c: string; v: string | null }

// Où réparer ce qui n'a pas suivi.
function lienVers(d: Detail): string | null {
  switch (d.kind) {
    case 'contact': return d.ici && `/studio/contacts/${d.ici}`;
    case 'course': return d.ici && `/admin/produits/${d.ici}`;
    case 'lesson': return d.ici && `/admin/lecons/${d.ici}`;
    case 'product': return d.ici && `/studio/offres/${d.ici}`;
    case 'price': return d.parent_ici && `/studio/offres/${d.parent_ici}`;
    case 'funnel': return d.ici && `/studio/tunnels/${d.ici}`;
    case 'step': return d.ici && d.parent_ici && `/studio/tunnels/${d.parent_ici}/etapes/${d.ici}`;
    case 'campaign': return d.ici && `/studio/emails/sequences/${d.ici}`;
    case 'mail': return d.ici && d.parent_ici && `/studio/emails/sequences/${d.parent_ici}/${d.ici}`;
    case 'newsletter': return d.ici && `/studio/emails/broadcasts/${d.ici}`;
    case 'rule': return d.ici && `/studio/automatisations/${d.ici}`;
    default: return null;
  }
}

async function manques(p: Passage): Promise<Bilan['manques']> {
  const [totaux, details] = await Promise.all([
    q<{ kind: Sorte; c: string; n: number }>(
      `select i.kind, n->>'c' as c, sum(coalesce((n->>'n')::int, 1))::int as n from import_items i cross join lateral jsonb_array_elements(i.notes) n where i.import_id = $1 group by 1, 2`, [p.id]),
    q<Detail>(
      `select * from (
         select i.kind, coalesce(nullif(i.name, ''), k.email, '') as name, i.local_id as ici, pa.name as parent, pa.local_id as parent_ici, n->>'c' as c, n->>'v' as v, i.position,
           row_number() over (partition by n->>'c' order by i.kind, pa.position nulls first, i.position) as rang
         from import_items i cross join lateral jsonb_array_elements(i.notes) n left join import_items pa on pa.kind = ${PARENT} and pa.remote_id = i.parent_id
           left join contacts k on i.kind = 'contact' and k.id = i.local_id and k.deleted_at is null
         where i.import_id = $1 and (i.name <> '' or n ? 'v' or k.email is not null)) x where rang <= ${PAR_CODE} order by c, rang`, [p.id]),
  ]);
  const dansChapitre = new Map<Chapitre, Map<string, Manque>>();
  for (const t of totaux) {
    const ph = phrase(t.c);
    if (!ph) continue;
    const propre = t.c === 'illisible' || t.c === 'echec' ? SORTES_DITES[t.kind]?.chapitre ?? 'funnels' : ph.chapitre;
    // Une image peut venir d'un e-mail, d'une formation, d'un produit ou d'une règle quand les tunnels n'ont pas été demandés.
    const chapitre = t.kind === 'image' ? (['funnels', 'emails', 'courses', 'products', 'rules'] as const).find((c) => p.choices.chapters.includes(c)) ?? propre : propre;
    const m = dansChapitre.get(chapitre) ?? new Map<string, Manque>();
    dansChapitre.set(chapitre, m);
    const deja = m.get(t.c);
    if (deja) deja.n += t.n; else m.set(t.c, { code: t.c, titre: ph.titre, aide: ph.aide, n: t.n, details: [] });
  }
  const partout = [...dansChapitre.entries()];
  for (const d of details) {
    const m = partout.flatMap(([ch, l]) => { const x = l.get(d.c); return x && (d.c !== 'illisible' && d.c !== 'echec' || SORTES_DITES[d.kind]?.chapitre === ch) ? [x] : []; })[0];
    // Le détail redit parfois le nom, ou l'inverse : il ne s'écrit qu'une fois.
    const nom = d.v && d.v !== d.name && d.v.includes(d.name) ? null : d.name, detail = d.v && !d.name.includes(d.v) ? d.v : null;
    const morceaux = [d.kind === 'step' || d.kind === 'price' ? d.parent : null, nom, detail].filter((x): x is string => Boolean(x));
    if (m && morceaux.length) m.details.push({ texte: morceaux.join(' · '), lien: lienVers(d) });
  }
  const ordre = (c: Chapitre) => LISTE_CHAPITRES.indexOf(c);
  return partout.sort(([a], [b]) => ordre(a) - ordre(b)).map(([chapitre, m]) => ({ chapitre, manques: [...m.values()].sort((a, b) => b.n - a.n) }));
}

export async function bilan(p: Passage): Promise<Bilan> {
  const [l, m, f] = await Promise.all([
    lignes(p), manques(p),
    q<Fichier & { total: number }>(`select name as nom, data->>'url' as url, count(*) over ()::int as total from import_items where import_id = $1 and kind = 'file' and data ? 'url' order by position limit 1000`, [p.id]),
  ]);
  const ordre = Object.keys(SORTES_DITES), refus = p.cursor.refus ?? [];
  return {
    chapitres: LISTE_CHAPITRES.filter((c) => p.choices.chapters.includes(c)).map((chapitre) => ({ chapitre, refuse: LISTES[chapitre].some((r) => refus.includes(r)), lignes: l.filter((x) => SORTES_DITES[x.sorte]!.chapitre === chapitre).sort((a, b) => ordre.indexOf(a.sorte) - ordre.indexOf(b.sorte)) })),
    manques: m, refus: refus.map((r) => PARTIES[r] ?? r), ecarts: direEcarts(p.cursor.ecarts), fichiers: f.map(({ nom, url }) => ({ nom, url })), autresFichiers: (f[0]?.total ?? 0) - f.length,
  };
}

/** Où en est l'écriture : ce qui est rangé, sur tout ce qui a été lu. */
export async function avancement(id: string): Promise<{ faits: number; total: number }> {
  return (await one<{ faits: number; total: number }>(`select count(*) filter (where state <> 'read')::int as faits, count(*)::int as total from import_items where import_id = $1`, [id]))!;
}
