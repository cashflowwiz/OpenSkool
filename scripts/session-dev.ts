// Ouvre une session d'administrateur dans la base LOCALE et écrit le cookie à passer aux requêtes d'essai
// (curl -b "em_session=…"). À lancer serveur arrêté : la base locale ne s'ouvre que dans un processus à la fois.
// Refuse de tourner sur une vraie base.
import { q, one } from '../src/lib/db';
import { jeton, empreinte } from '../src/lib/securite';

if (process.env.DATABASE_URL || process.env.POSTGRES_URL) { console.error('Refused: DATABASE_URL is set.'); process.exit(1); }

async function main() {
  const email = (process.argv[2] ?? 'admin@example.com').toLowerCase();
  const u = await one<{ id: string }>(`select id from users where email = $1 and is_admin`, [email]);
  if (!u) { console.error(`No administrator ${email}: run npm run db:seed first.`); process.exit(1); }
  const t = jeton();
  await q(`insert into sessions (user_id, token_hash, expires_at) values ($1, $2, now() + interval '30 days')`, [u.id, empreinte(t)]);
  console.log(`em_session=${t}`);
  process.exit(0);
}
main();
