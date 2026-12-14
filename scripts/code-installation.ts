// Tire un nouveau code d'installation et l'écrit ici (base de DATABASE_URL ou POSTGRES_URL, sinon base locale).
// Sert quand le code du premier démarrage a été perdu. Sans effet une fois l'installation finie.
import { one } from '../src/lib/db';
import { nouveauCode, annoncerCode } from '../src/lib/installation';

async function main() {
  if (await one(`select 1 from meta where cle = 'installation_faite'`)) { console.log('Ce site est déjà installé : connectez-vous avec l\'adresse du formateur.'); process.exit(0); }
  if (await one(`select 1 from users where is_admin limit 1`)) { console.log('Le compte du formateur existe déjà : connectez-vous avec son adresse, puis ouvrez /installation.'); process.exit(0); }
  annoncerCode(await nouveauCode());
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
