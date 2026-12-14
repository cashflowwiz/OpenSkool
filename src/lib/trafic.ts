// Le trafic de la page de vente, compté par le serveur : les bloqueurs de traqueurs ne le cachent pas, comme ils
// cachent Google Analytics. Un visiteur est reconnu par une empreinte salée (REGLAGES_CLE) de son IP et de son
// navigateur ; l'IP n'est jamais gardée. Les robots et les préchargements ne comptent pas.
import 'server-only';
import { q } from './db';
import { empreinte } from './securite';
import { fuseau } from './config';

const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|curl|wget|python|httpclient|headless|lighthouse|monitor|uptime|scan|fetch|axios|go-http|java\//i;

export async function noterTrafic(page: string, ip: string, ua: string | null, prechargement: boolean): Promise<void> {
  if (prechargement || !ua || ROBOT.test(ua) || ip === 'inconnue') return;
  const sel = process.env.REGLAGES_CLE ?? 'local';
  await q(
    `insert into trafic (jour, page, visiteur) values ((now() at time zone '${fuseau()}')::date, $1, $2)
     on conflict (jour, page, visiteur) do update set vues = trafic.vues + 1`,
    [page, empreinte(`trafic:${sel}:${ip}:${ua.slice(0, 300)}`)]);
}
