// Le contenu de démonstration proposé à l'installation : deux formations publiées, avec leurs sections et leçons, à
// modifier ou supprimer dans l'admin. Une leçon de chaque formation est en accès libre, pour montrer l'aperçu.
type Requete = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const VIDEO = 'https://vimeo.com/76979871';
const TEXTE = `## Ce qu'il faut retenir

- Commencez petit : une offre, un canal, un prix.
- Mesurez **avant** d'optimiser.
- Notez vos chiffres chaque semaine.

> Le meilleur moment pour vendre, c'est avant d'avoir construit.`;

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
  await formation(q, 'premiere-formation', 'Lancer son offre', 'Le programme pour lancer une offre rentable en 30 jours.', [
    ['Bien démarrer', ['Bienvenue dans le programme', 'Trouver son idée en 48 heures', 'Valider avant de construire']],
    ['Vendre', ['Écrire son offre', 'Fixer son prix', 'Le premier client']],
    ['Durer', ['Automatiser sans coder', 'Le tableau de bord hebdomadaire']],
  ], 0);
  await formation(q, 'masterclass-prix', 'Masterclass prix', 'Deux heures pour revoir ses prix sans perdre ses clients.', [
    ['La méthode', ['Pourquoi vos prix sont trop bas', 'Les trois paliers', 'Annoncer une hausse']],
  ], 1);
}
