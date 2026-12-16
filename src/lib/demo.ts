// Le contenu de démonstration proposé à l'installation : deux formations publiées, avec leurs sections et leçons, à
// modifier ou supprimer dans l'admin. Une leçon de chaque formation est en accès libre, pour montrer l'aperçu.
type Requete = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const VIDEO = 'https://vimeo.com/76979871';
const TEXTE = `## Key takeaways

- Start small: one offer, one channel, one price.
- Measure **before** you optimize.
- Track your numbers every week.

> The best time to sell is before you build.`;

const slugifier = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

async function formation(q: Requete, slug: string, titre: string, description: string, plan: [string, string[]][], position: number) {
  const [p] = await q<{ id: string }>(
    `insert into products (slug, title, description, published, position) values ($1,$2,$3,true,$4)
     on conflict (slug) do update set title = excluded.title returning id`, [slug, titre, description, position]);
  if ((await q(`select 1 from sections where product_id = $1`, [p.id])).length) return;
  let si = 0;
  for (const [section, lecons] of plan) {
    const [s] = await q<{ id: string }>(`insert into sections (product_id, title, position) values ($1,$2,$3) returning id`, [p.id, section, si++]);
    let li = 0;
    for (const t of lecons) {
      await q(`insert into lessons (product_id, section_id, slug, title, video_url, body_md, published, published_at, position, is_free_preview)
               values ($1,$2,$3,$4,$5,$6,true,now(),$7,$8)`, [p.id, s.id, slugifier(t), t, VIDEO, TEXTE, li, si === 1 && li === 0]);
      li++;
    }
  }
}

export async function contenuDemo(q: Requete): Promise<void> {
  await formation(q, 'launch-your-offer', 'Launch your offer', 'The program to launch a profitable offer in 30 days.', [
    ['Getting started', ['Welcome to the program', 'Find your idea in 48 hours', 'Validate before you build']],
    ['Selling', ['Write your offer', 'Set your price', 'Your first customer']],
    ['Making it last', ['Automate without code', 'The weekly dashboard']],
  ], 0);
  await formation(q, 'pricing-masterclass', 'Pricing masterclass', 'Two hours to rethink your prices without losing customers.', [
    ['The method', ['Why your prices are too low', 'The three tiers', 'Announcing a price increase']],
  ], 1);
}
