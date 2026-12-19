// Un site de démonstration n'écrit à personne, même avec un service d'envoi réglé : n'importe qui y tape l'adresse de
// n'importe qui, et rattacher un domaine règle un service tout seul. Chaque envoi est aussi rejoué sur un vrai site, où
// il doit partir : sans quoi un réglage oublié ici ferait passer l'essai pour rien. Aucun réseau, base en mémoire.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { q } from '../src/lib/db';
import { envoyer } from '../src/lib/mail';
import { envoyerAnnonce, envoyerBienvenue, envoyerConnexion } from '../src/lib/mails';
import { changerStatutSms, enregistrerContact } from '../src/lib/studio/contacts';
import { ecrireExpediteur } from '../src/lib/studio/expediteur';
import { creerAffilie, envoyerLien } from '../src/lib/studio/affiliation/affilies';
import { envoyerEmailAuContact } from '../src/lib/studio/messages/envoi';
import { envoyerSmsAuContact } from '../src/lib/studio/sms/envoi';
import { ecrireExpediteurSms, ecrireHeures } from '../src/lib/studio/sms/reglages';

const MAILS: Record<string, Record<string, string>> = {
  ExtraOrbital: { SES_API_URL: 'https://send.example.com', SES_API_KEY: 'essai', SES_FROM_DOMAIN: 'e.example.com' },
  Resend: { RESEND_API_KEY: 'essai', MAIL_FROM: 'Demo <demo@example.com>' },
  'Amazon SES': { SES_ACCESS_KEY_ID: 'essai', SES_SECRET_ACCESS_KEY: 'essai', MAIL_FROM: 'Demo <demo@example.com>' },
};
const TWILIO = { TWILIO_ACCOUNT_SID: `AC${'0'.repeat(32)}`, TWILIO_AUTH_TOKEN: 'essai' };
const REGLAGES = ['DEMO_SITE', ...Object.keys(TWILIO), ...Object.values(MAILS).flatMap((m) => Object.keys(m))];

// Le nombre d'appels sortants de ce geste, avec ces réglages et eux seuls. Chaque message reçoit son identifiant.
let n = 0;
async function appels(t: TestContext, reglages: Record<string, string>, geste: () => Promise<unknown>): Promise<number> {
  for (const k of REGLAGES) delete process.env[k];
  Object.assign(process.env, reglages);
  const sortie = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: `essai_${++n}`, sid: `SMessai${n}` }));
  try { await geste(); return sortie.mock.callCount(); } finally { sortie.mock.restore(); }
}

for (const [service, reglages] of Object.entries(MAILS)) {
  test(`${service} réglé : un vrai site envoie ses e-mails, une démonstration aucun`, async (t) => {
    const journal = t.mock.method(console, 'log', () => {});
    for (const flux of ['transactionnel', 'annonce'] as const) {
      const geste = () => envoyer({ to: 'someone@example.com', subject: 'Hello', html: '<p>Hi</p>', text: 'Hi', flux });
      assert.equal(await appels(t, reglages, geste), 1);
      assert.equal(await appels(t, { ...reglages, DEMO_SITE: 'demo' }, geste), 0, flux);
    }
    assert.deepEqual(journal.mock.calls.map((c) => String(c.arguments[0])).filter((l) => l.startsWith('[demo]')), Array(2).fill('[demo] email not sent: Hello'));
  });
}

test('connexion, accès, annonces, reçus, séquences, affiliés, SMS : rien ne part d\'une démonstration, tout y est noté envoyé', async (t) => {
  t.mock.method(console, 'log', () => {});
  await ecrireExpediteur({ nom: 'Demo', email: '', repondre_a: '', adresse_postale: '1 Example Street' });
  await ecrireExpediteurSms({ mode: 'numero', numero: '+14155550100', nom: '', service: '', reponses: true });
  await ecrireHeures({ generale: { jours: [0, 1, 2, 3, 4, 5, 6], debut: '00:00', fin: '23:59' }, pays: {} });
  const { contact: c } = await enregistrerContact({ email: 'lea@example.com', phone: '+14155550177' });
  await changerStatutSms(c.id, 'opted_in', { source: 'essai' });
  await creerAffilie(c, { statut: 'active' });

  const email = (kind: 'broadcast' | 'sequence' | 'automation' | 'transactional') => () => envoyerEmailAuContact(c.id, { subject: 'Hello', body_md: 'Hi', kind });
  const gestes: Record<string, () => Promise<unknown>> = {
    connexion: () => envoyerConnexion('lea@example.com', 'jeton', '123456', '/'),
    accès: () => envoyerBienvenue('lea@example.com', ['Launch Workshop'], 'jeton'),
    annonce: () => envoyerAnnonce('lea@example.com', 'News', 'Hi', 'https://example.com/', 'jeton'),
    newsletter: email('broadcast'), séquence: email('sequence'), automatisation: email('automation'), reçu: email('transactional'),
    affilié: () => envoyerLien('lea@example.com'),
    SMS: () => envoyerSmsAuContact(c.id, { body: 'Hi', kind: 'automation' }),
  };
  for (const [nom, geste] of Object.entries(gestes)) {
    const reglages = { ...MAILS.ExtraOrbital, ...TWILIO };
    assert.equal(await appels(t, reglages, geste), 1, `${nom}, vrai site`);
    assert.equal(await appels(t, { ...reglages, DEMO_SITE: 'demo' }, geste), 0, `${nom}, démonstration`);
  }
  // Cinq messages du studio, chacun écrit deux fois : aucun en échec ni en attente.
  const etats = await q<{ status: string; n: number }>(`select status, count(*)::int as n from messages_out group by status`);
  assert.deepEqual(etats.map((e) => [e.status, e.n]), [['sent', 10]]);
});
