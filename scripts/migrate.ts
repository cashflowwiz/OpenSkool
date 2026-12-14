// Applique le schéma (idempotent) sur la base de DATABASE_URL, ou sur la base locale.
import { appliquerSchema } from '../src/lib/db';

appliquerSchema().then(() => { console.log('Schéma appliqué.'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
