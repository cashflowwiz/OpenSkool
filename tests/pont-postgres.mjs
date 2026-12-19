// Fait passer les essais par le vrai pilote en ligne (postgres.js), sans serveur Postgres à installer : une base PGlite
// en mémoire répond derrière un port local, avec le protocole de Postgres. `npm run test:pilote`.
// Les deux pilotes n'encodent pas tout pareil (jsonb, grands entiers, dates) : ce que PGlite seul laisse passer casse en ligne.
import { createServer } from 'node:net';

// Seulement dans les processus qui exécutent un fichier d'essai, pas dans ceux qui les lancent.
if (process.env.NODE_TEST_CONTEXT) {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = await PGlite.create();

  const message = (type, corps) => {
    const b = Buffer.alloc(5 + corps.length);
    b.write(type, 0); b.writeInt32BE(4 + corps.length, 1); corps.copy(b, 5);
    return b;
  };
  const accueil = Buffer.concat([
    message('R', Buffer.from([0, 0, 0, 0])),
    ...[['server_version', '17.0'], ['client_encoding', 'UTF8'], ['DateStyle', 'ISO, MDY'], ['integer_datetimes', 'on'], ['standard_conforming_strings', 'on']]
      .map(([k, v]) => message('S', Buffer.from(`${k}\0${v}\0`))),
    message('K', Buffer.alloc(8)), message('Z', Buffer.from('I')),
  ]);

  // PGlite n'a qu'une session : une connexion la garde jusqu'à la fin de sa requête ou de sa transaction.
  let tenant = null;
  const attente = [];
  const prendre = (c) => new Promise((r) => { if (!tenant || tenant === c) { tenant = c; r(); } else attente.push([c, r]); });
  const rendre = () => { const s = attente.shift(); tenant = s ? s[0] : null; s?.[1](); };

  const serveur = createServer((prise) => {
    let tampon = Buffer.alloc(0), ouvert = false, file = Promise.resolve();
    const traiter = async (m) => {
      await prendre(prise);
      const r = Buffer.from(await db.execProtocolRaw(m));
      if (!prise.destroyed) prise.write(r);
      // ReadyForQuery « I » en fin de réponse : plus rien en cours, la session se libère.
      if (r.length >= 6 && r[r.length - 6] === 0x5a) { if (r[r.length - 1] === 0x49) rendre(); }
    };
    prise.on('data', (d) => {
      tampon = Buffer.concat([tampon, d]);
      for (;;) {
        const debut = ouvert ? 1 : 0;
        if (tampon.length < debut + 4) return;
        const taille = debut + tampon.readInt32BE(debut);
        if (tampon.length < taille) return;
        const m = tampon.subarray(0, taille);
        tampon = tampon.subarray(taille);
        if (!ouvert) { ouvert = true; prise.write(accueil); continue; }
        if (m[0] === 0x58) { prise.end(); return; }
        file = file.then(() => traiter(new Uint8Array(m))).catch((e) => { console.error('pont:', e.message); prise.destroy(); });
      }
    });
    prise.on('error', () => {});
    prise.on('close', () => { if (tenant === prise) rendre(); });
    prise.unref();
  });
  await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
  serveur.unref();
  process.env.DATABASE_URL = `postgres://essai:essai@127.0.0.1:${serveur.address().port}/essai`;
}
