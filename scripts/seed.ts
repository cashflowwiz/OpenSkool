// Remplit une base de démonstration (la base locale, ou en ligne une base VIDE avec DEMO_EN_LIGNE=1) : l'installation faite (formateur ADMIN_EMAILS ou admin@example.com),
// deux formations, des clients fictifs (adresses @example.com) et leurs paiements. Refuse de tourner sur une base qui a déjà un compte.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { q } from '../src/lib/db';
import { appliquerCommande } from '../src/lib/paiements/commandes';
import { creerUtilisateur } from '../src/lib/comptes';
import { commande } from '../tests/fabrique';
import { contenuDemo } from '../src/lib/demo';
import { DEPART } from '../src/lib/edition';
import { demoStudio } from './demo-studio';

const enLigne = Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL);
if (enLigne && process.env.DEMO_EN_LIGNE !== '1') { console.error('Refused: DATABASE_URL is set. To fill an EMPTY online database with the demo, add DEMO_EN_LIGNE=1.'); process.exit(1); }

async function main() {
  if (enLigne && (await q(`select 1 from users limit 1`)).length) { console.error('Refused: this database already has accounts.'); process.exit(1); }
  await contenuDemo(q);
  // Les formations de démonstration reliées à des produits de paiement fictifs.
  await q(`update products set payment_ref = 'prod_demo_1' where slug = 'launch-your-offer'`);
  await q(`update products set payment_ref = 'prod_demo_2' where slug = 'pricing-masterclass'`);

  const admin = (process.env.ADMIN_EMAILS ?? 'admin@example.com').split(',')[0].trim().toLowerCase();
  const u = await creerUtilisateur(admin, 'Alex Morgan');
  await q(`update users set is_admin = true, prenom = coalesce(prenom, 'Alex') where id = $1`, [u.id]);
  await q(`insert into meta (cle, valeur) values ('installation_faite', now()::text) on conflict (cle) do nothing`);
  await q(`insert into meta (cle, valeur) values ('reglage_marque', $1) on conflict (cle) do nothing`, [JSON.stringify({ nom: 'Demo', description: 'Courses and a community to launch your offer and get your first customers.', couleur: '#111111', emailSupport: 'hello@example.com', liens: [{ nom: 'Website', url: 'https://example.com' }] })]);

  // La page de vente de démonstration, en ligne à la racine : une vidéo, deux images, les chiffres et le créateur.
  if (!(await q(`select 1 from meta where cle = 'reglage_vente'`)).length) {
    const images: string[] = [];
    for (const nom of ['formation', 'classement']) {
      const [x] = await q<{ id: string }>(`insert into images (contenu, type) values ($1, 'image/webp') returning id`, [readFileSync(join(process.cwd(), 'site', 'img', `${nom}.webp`))]);
      images.push(`/api/image/${x.id}`);
    }
    await q(`insert into meta (cle, valeur) values ('reglage_vente', $1)`, [JSON.stringify({
      active: true, titre: 'Launch your offer in 30 days', bouton: 'Join', prix: '$47 per month', mention: 'Cancel anytime.', lien: 'https://example.com/checkout',
      accroche: 'A step-by-step program for coaches and freelancers, and a community of people doing the same work at the same time.',
      points: ['Eight lessons, from the idea to the first customer', 'The pricing masterclass', 'A live Q&A every Thursday', 'The community, private messages and leaderboards'],
      video: 'https://vimeo.com/76979871', images,
    })]);
  }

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
  // Studio ouvert, ces clients sont aussi des contacts : ils datent de leur premier achat, pas d'aujourd'hui.
  await q(`update contacts c set created_at = o.le from (select user_id, min(first_paid_at) as le from orders group by user_id) o where o.user_id = c.user_id`);
  await q(`update events e set at = c.created_at from contacts c where c.id = e.contact_id and e.type = 'contact.created'`);
  // Un membre de démonstration avec de la progression et des commentaires.
  const [camille] = await q<{ id: string }>(`select id from users where email = 'camille@example.com'`);
  const lecons = await q<{ id: string }>(`select l.id from lessons l join products p on p.id = l.product_id where p.slug = 'launch-your-offer' order by (select position from sections s where s.id = l.section_id), l.position limit 3`);
  for (const l of lecons.slice(0, 2)) await q(`insert into progress (user_id, lesson_id) values ($1,$2) on conflict do nothing`, [camille.id, l.id]);
  const [hugo] = await q<{ id: string }>(`select id from users where email = 'hugo@example.com'`);
  if (!(await q(`select 1 from comments`)).length) {
    await q(`insert into comments (lesson_id, user_id, body) values ($1,$2,$3)`, [lecons[1].id, hugo.id, 'Very clear. Does the method also work for a local service business?']);
    await q(`insert into comments (lesson_id, user_id, body) values ($1,$2,$3)`, [lecons[1].id, camille.id, 'The part about the 48 hours got me unstuck, thanks!']);
  }
  // La Communauté de démonstration : des publications, des réponses et des pouces étalés dans le temps (points et
  // classement), puis une conversation privée.
  if (!(await q(`select 1 from discussions`)).length) {
    const membres = await q<{ id: string; prenom: string }>(`select id, prenom from users where email like '%@example.com' and not is_admin order by email`);
    await q(`update users set prenom = split_part(name, ' ', 1) where email like '%@example.com' and prenom is null and name is not null`);
    const [cat] = await q<{ id: string }>(`select id from communaute_categories where nom = 'Discussions'`);
    const sujets = ['Signed my first client thanks to module 2', 'Which tool do you use for invoices?', 'Hi everyone, fitness coach from Lyon here', 'My take on the pricing masterclass', 'How long until your first sale?', 'My numbers after 3 months'];
    let k = 0;
    for (const [j, titre] of sujets.entries()) {
      const auteur = membres[(j * 5) % membres.length];
      const [d] = await q<{ id: string }>(`insert into discussions (user_id, titre, corps, categorie_id, created_at, activite_at) values ($1, $2, $3, $4, now() - make_interval(days => $5), now() - make_interval(days => $5)) returning id`,
        [auteur.id, titre, 'Sharing where I\u2019m at, feedback welcome.', cat.id, j * 4 + 1]);
      for (let r = 0; r < 3; r++) {
        const rep = membres[(j * 3 + r + 1) % membres.length];
        const [x] = await q<{ id: string }>(`insert into discussion_reponses (discussion_id, user_id, corps, created_at) values ($1, $2, $3, now() - make_interval(days => $4)) returning id`,
          [d.id, rep.id, 'Thanks for sharing, this helps a lot.', j * 4 + 1]);
        for (let v = 0; v < (r + j) % 4; v++) {
          const votant = membres[(k++ * 7) % membres.length];
          if (votant.id !== rep.id) await q(`insert into communaute_votes (user_id, cible, created_at) values ($1, $2, now() - make_interval(days => $3)) on conflict do nothing`, [votant.id, x.id, (k * 3) % 60]);
        }
      }
      for (let v = 0; v < 4 + ((j * 7) % 14); v++) {
        const votant = membres[(k++ * 5) % membres.length];
        if (votant.id !== auteur.id) await q(`insert into communaute_votes (user_id, cible, created_at) values ($1, $2, now() - make_interval(days => $3)) on conflict do nothing`, [votant.id, d.id, (k * 2) % 45]);
      }
    }
    // Une annonce épinglée du formateur avec une image, et un sondage récent avec ses votes.
    const [annonces] = await q<{ id: string }>(`select id from communaute_categories where nom = 'Announcements'`);
    const [questions] = await q<{ id: string }>(`select id from communaute_categories where nom = 'Questions'`);
    const [live] = await q<{ id: string }>(`insert into discussions (user_id, titre, corps, categorie_id, epinglee, created_at, activite_at) values ($1, $2, $3, $4, true, now() - interval '2 hours', now() - interval '2 hours') returning id`,
      [u.id, 'Live Q&A this Thursday at 7 pm', 'Bring your questions on pricing and your first sales. The replay goes into the course.', annonces.id]);
    const image = readFileSync(join(process.cwd(), 'scripts', 'demo', 'live.webp'));
    await q(`insert into communaute_pieces (discussion_id, nom, type, taille, contenu, position) values ($1, 'live.webp', 'image/webp', $2, $3, 0)`, [live.id, image.length, image]);
    for (let v = 0; v < 12; v++) await q(`insert into communaute_votes (user_id, cible) values ($1, $2) on conflict do nothing`, [membres[(v * 3) % membres.length].id, live.id]);
    const sondeur = membres[2];
    const [sondage] = await q<{ id: string }>(`insert into discussions (user_id, titre, corps, categorie_id, created_at, activite_at) values ($1, $2, $3, $4, now() - interval '25 minutes', now() - interval '10 minutes') returning id`,
      [sondeur.id, 'What should the next bonus module cover?', 'Vote below, the creator said the winner gets recorded next month.', questions.id]);
    const choix = [['Facebook ads', 9], ['E-mail sequences', 6], ['Sales calls', 3]] as const;
    let votant = 0;
    for (const [i, [texte, voix]] of choix.entries()) {
      const [o] = await q<{ id: string }>(`insert into sondage_options (discussion_id, texte, position) values ($1, $2, $3) returning id`, [sondage.id, texte, i]);
      for (let n = 0; n < voix; n++) await q(`insert into sondage_votes (user_id, discussion_id, option_id) values ($1, $2, $3) on conflict do nothing`, [membres[votant++ % membres.length].id, sondage.id, o.id]);
    }
    for (let v = 0; v < 5; v++) await q(`insert into communaute_votes (user_id, cible) values ($1, $2) on conflict do nothing`, [membres[(v * 5 + 1) % membres.length].id, sondage.id]);
    for (const [r, corps] of ['Facebook ads, no hesitation.', 'E-mail sequences please, my list is asleep.'].entries())
      await q(`insert into discussion_reponses (discussion_id, user_id, corps, created_at) values ($1, $2, $3, now() - make_interval(mins => $4))`, [sondage.id, membres[(r * 4 + 6) % membres.length].id, corps, 20 - r * 10]);
    const [lea] = await q<{ id: string }>(`select id from users where email = 'lea@example.com'`);
    const echanges: [string, string, number][] = [[hugo.id, 'Hi Léa, did you finish module 2?', 50], [lea.id, 'Yes, last night. The part on quotes is great.', 45], [lea.id, 'Want to talk about it at the next live?', 44], [hugo.id, 'Sure, see you Thursday!', 3]];
    const [c] = await q<{ id: string }>(`insert into conversations (a, b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid)) returning id`, [hugo.id, lea.id]);
    for (const [de, corps, min] of echanges) await q(`insert into messages_prives (conversation_id, user_id, corps, created_at) values ($1, $2, $3, now() - make_interval(mins => $4))`, [c.id, de, corps, min]);
    // Hugo a écrit en dernier : il a tout lu ; Léa a un message non lu.
    await q(`update conversations set dernier_at = now() - interval '3 minutes',
               a_lu_at = case when a = $2 then now() else now() - interval '10 minutes' end,
               b_lu_at = case when b = $2 then now() else now() - interval '10 minutes' end where id = $1`, [c.id, hugo.id]);
  }
  if (DEPART === 'tout') await demoStudio();
  console.log(`Demo ready: ${prenoms.length} fake customers, creator ${admin}.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
