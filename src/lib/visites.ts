// Les sessions de chaque membre (au sens des visites) et ses adresses IP différentes, pour l'onglet Abonnés de l'admin.
// Une session dure tant que le membre revient avant 30 minutes d'inactivité. L'IP n'est gardée que par empreinte.
import 'server-only';
import { q, one } from './db';
import { empreinte } from './securite';

const PAUSE_MS = 30 * 60e3;
const ECRITURE_MS = 60e3;

export async function noterVisite(userId: string, ip: string): Promise<void> {
  const v = await one<{ id: string; fin: Date }>(`select id, fin from visites where user_id = $1 order by fin desc limit 1`, [userId]);
  const ecart = v ? Date.now() - new Date(v.fin).getTime() : Infinity;
  if (ecart < ECRITURE_MS) return;
  if (ecart < PAUSE_MS) await q(`update visites set fin = now() where id = $1`, [v!.id]);
  else await q(`insert into visites (user_id) values ($1)`, [userId]);
  if (ip && ip !== 'inconnue') {
    await q(`insert into user_ips (user_id, ip_hash) values ($1, $2) on conflict (user_id, ip_hash) do update set last_seen = now()`,
      [userId, empreinte(`ip:${ip}`)]);
  }
}
