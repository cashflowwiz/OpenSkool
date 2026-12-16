// Tire un nouveau code d'installation et l'écrit ici (base de DATABASE_URL ou POSTGRES_URL, sinon base locale).
// Sert quand le code du premier démarrage a été perdu. Sans effet une fois l'installation finie.
import { one } from '../src/lib/db';
import { nouveauCode, annoncerCode } from '../src/lib/installation';

async function main() {
  if (await one(`select 1 from meta where cle = 'installation_faite'`)) { console.log('This site is already set up: log in with the creator\'s e-mail.'); process.exit(0); }
  if (await one(`select 1 from users where is_admin limit 1`)) { console.log('The creator account already exists: log in with its e-mail, then open /installation.'); process.exit(0); }
  annoncerCode(await nouveauCode());
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
