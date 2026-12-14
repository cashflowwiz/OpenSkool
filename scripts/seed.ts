// Remplit la base LOCALE de démonstration : l'installation faite (formateur ADMIN_EMAILS ou admin@example.com),
// deux formations, des clients fictifs (adresses @example.com) et leurs paiements. Refuse de tourner sur une vraie base.
import { q } from '../src/lib/db';
import { appliquerCommande } from '../src/lib/paiements/commandes';
import { creerUtilisateur } from '../src/lib/comptes';
import { commande } from '../tests/fabrique';
import { contenuDemo } from '../src/lib/demo';

if (process.env.DATABASE_URL || process.env.POSTGRES_URL) { console.error('Refus : DATABASE_URL est posée. La démonstration ne remplit que la base locale.'); process.exit(1); }

async function main() {
  await contenuDemo(q);
  // Les formations de démonstration reliées à des produits de paiement fictifs.
  await q(`update products set payment_ref = 'prod_demo_1' where slug = 'premiere-formation'`);
  await q(`update products set payment_ref = 'prod_demo_2' where slug = 'masterclass-prix'`);

  const admin = (process.env.ADMIN_EMAILS ?? 'admin@example.com').split(',')[0].trim().toLowerCase();
  const u = await creerUtilisateur(admin, 'Formateur');
  await q(`update users set is_admin = true, prenom = coalesce(prenom, 'Formateur') where id = $1`, [u.id]);
  await q(`insert into meta (cle, valeur) values ('installation_faite', now()::text) on conflict (cle) do nothing`);
  await q(`insert into meta (cle, valeur) values ('reglage_marque', $1) on conflict (cle) do nothing`, [JSON.stringify({ nom: 'Démo', couleur: '#111111', emailSupport: 'bonjour@example.com', liens: [{ nom: 'Site', url: 'https://example.com' }] })]);

  const prenoms = ['Camille', 'Hugo', 'Léa', 'Nathan', 'Chloé', 'Lucas', 'Manon', 'Théo', 'Inès', 'Louis', 'Jade', 'Arthur', 'Zoé', 'Jules', 'Alice', 'Gabriel', 'Lina', 'Raphaël', 'Emma', 'Adam', 'Sarah', 'Noah', 'Rose', 'Paul'];
  const jour = 86400e3;
  const maintenant = Date.now();
  let i = 0;
  for (const prenom of prenoms) {
    const email = `${prenom.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}@example.com`;
    const age = 20 + ((i * 37) % 330);
    const debut = new Date(maintenant - age * jour);
    const mois = Math.max(1, Math.floor(age / 30));
    const cas = i % 8;
    const o = cas === 6
      ? commande({ email, prenom, nom: 'Martin', produit: 'prod_demo_1', statut: 'expired', debut, paiements: Math.max(1, mois - 3), finPeriode: new Date(maintenant - ((i % 25) + 1) * jour) })
      : cas === 5
        ? commande({ email, prenom, nom: 'Bernard', produit: 'prod_demo_1', statut: 'canceling', debut, paiements: mois })
        : cas === 7
          ? commande({ email, prenom, nom: 'Petit', produit: 'prod_demo_2', mode: 'one_off', montant: 197, debut })
          : cas === 3
            ? commande({ email, prenom, nom: 'Durand', produit: 'prod_demo_1', interval: 'year', montant: 470, debut, paiements: 1 })
            : commande({ email, prenom, nom: 'Leroy', produit: 'prod_demo_1', debut, paiements: mois });
    await appliquerCommande(o, true);
    i++;
  }
  // Un membre de démonstration avec de la progression et des commentaires.
  const [camille] = await q<{ id: string }>(`select id from users where email = 'camille@example.com'`);
  const lecons = await q<{ id: string }>(`select l.id from lessons l join products p on p.id = l.product_id where p.slug = 'premiere-formation' order by (select position from sections s where s.id = l.section_id), l.position limit 3`);
  for (const l of lecons.slice(0, 2)) await q(`insert into progress (user_id, lesson_id) values ($1,$2) on conflict do nothing`, [camille.id, l.id]);
  const [hugo] = await q<{ id: string }>(`select id from users where email = 'hugo@example.com'`);
  if (!(await q(`select 1 from comments`)).length) {
    await q(`insert into comments (lesson_id, user_id, body) values ($1,$2,$3)`, [lecons[1].id, hugo.id, 'Très clair. Est-ce que la méthode marche aussi pour un service local ?']);
    await q(`insert into comments (lesson_id, user_id, body) values ($1,$2,$3)`, [lecons[1].id, camille.id, 'Le passage sur les 48 heures m\'a débloquée, merci !']);
  }
  console.log(`Démonstration prête : ${prenoms.length} clients fictifs, formateur ${admin}.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
