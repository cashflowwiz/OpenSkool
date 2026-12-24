// Le propriétaire d'un site neuf entre avec le code d'installation, et s'en ressert tant que le site ne peut pas envoyer
// d'e-mail : sans cela, il resterait dehors à la fin de sa session. Dès qu'un service d'envoi est réglé, le code n'ouvre
// plus rien. Joué comme en ligne (NODE_ENV=production), sans réseau, base en mémoire.
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { NODE_ENV: 'production', ALLOW_LOCAL_DB: '1' });
const SERVICES: Record<string, Record<string, string>> = {
  ExtraOrbital: { SES_API_URL: 'https://send.example.com', SES_API_KEY: 'essai', SES_FROM_DOMAIN: 'e.example.com' },
  Resend: { RESEND_API_KEY: 'essai' },
  'Amazon SES': { SES_ACCESS_KEY_ID: 'essai', SES_SECRET_ACCESS_KEY: 'essai' },
};
const CLES = ['SETUP_TOKEN', 'MAIL_OUTBOX', 'DEMO_SITE', ...Object.values(SERVICES).flatMap((s) => Object.keys(s))];
const regler = (r: Record<string, string> = {}) => { for (const k of CLES) delete process.env[k]; Object.assign(process.env, r); };

let db: typeof import('../src/lib/db'), mail: typeof import('../src/lib/mail'), ins: typeof import('../src/lib/installation');
before(async () => {
  [db, mail, ins] = await Promise.all([import('../src/lib/db'), import('../src/lib/mail'), import('../src/lib/installation')]);
  const { creerUtilisateur } = await import('../src/lib/comptes');
  await creerUtilisateur('owner@example.com', 'Owner'); await creerUtilisateur('member@example.com', 'Member');
  await db.q(`update users set is_admin = true where email = 'owner@example.com'`);
});
beforeEach(() => regler());

test('un site en ligne sans service d’envoi le sait ; chacun des services suffit', () => {
  assert.equal(mail.envoiPossible(), false);
  for (const [nom, reglages] of Object.entries(SERVICES)) { regler(reglages); assert.equal(mail.envoiPossible(), true, nom); }
  regler({ SES_API_URL: 'https://send.example.com', SES_API_KEY: 'essai' });
  assert.equal(mail.envoiPossible(), false, 'ExtraOrbital sans domaine');
  regler({ DEMO_SITE: 'demo' });
  assert.equal(mail.envoiPossible(), true, 'démonstration');
});

for (const origine of ['posé dans SETUP_TOKEN', 'tiré au premier démarrage']) {
  test(`code ${origine} : il rouvre le compte de l’administrateur, et lui seul, jusqu’au premier service d’envoi`, async () => {
    const pose = origine.includes('SETUP_TOKEN'), code = pose ? 'K7QX-9MPL-2RTW-HD4N' : await ins.nouveauCode();
    const sans: Record<string, string> = pose ? { SETUP_TOKEN: code } : {};
    regler(sans);
    await ins.terminerInstallation();
    const { id } = (await db.one<{ id: string }>(`select id from users where is_admin`))!;
    assert.equal(await ins.adminParCode('owner@example.com', code), id);
    assert.equal(await ins.adminParCode(' Owner@Example.com ', code.toLowerCase().replaceAll('-', ' ')), id, 'recopié à la main');
    for (const [email, c] of [['member@example.com', code], ['nobody@example.com', code], ['', code], [null, code], ['owner@example.com', `${code.slice(0, -1)}${code.endsWith('A') ? 'B' : 'A'}`], ['owner@example.com', ''], ['owner@example.com', code.slice(0, 5)]] as const) {
      assert.equal(await ins.adminParCode(email, c), null, `${email} ${c}`);
    }
    for (const [nom, reglages] of Object.entries(SERVICES)) { regler({ ...sans, ...reglages }); assert.equal(await ins.adminParCode('owner@example.com', code), null, nom); }
  });
}

test('un site qui envoie ses e-mails oublie le code dès qu’il a servi', async () => {
  await ins.nouveauCode();
  regler(SERVICES.Resend);
  await ins.oublierCode();
  regler();
  assert.equal(await db.one(`select 1 from meta where cle = 'installation_code'`), null);
});
