// L'appel d'une adresse extérieure (webhooks sortants, étape « Call a URL », pages et images d'un compte repris). L'adresse
// vient de l'administrateur : le serveur ne doit jamais servir à atteindre son propre réseau. Le nom est résolu ici, chaque adresse trouvée est
// contrôlée, et la connexion part vers celle qui vient d'être contrôlée (pas de seconde résolution entre les deux).
// Une redirection repasse par le même contrôle. Dix secondes en tout, redirections comprises.
import 'server-only';
import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import type { LookupFunction } from 'node:net';
import { estIp, estIpPublique, lireAdresse } from './adresse';

export const DELAI_MS = 10_000;
const REDIRECTIONS_MAX = 3;

export interface Reponse { statut: number; ms: number }
export interface Reseau {
  /** Remplacés par les essais seulement. */
  resoudre?: (hote: string) => Promise<{ address: string; family: number }[]>;
  permettre?: (ip: string, port: number) => boolean;
  ca?: string;
  delaiMs?: number;
}

export class AppelRefuse extends Error {}

const resoudreNom = (hote: string) => lookup(hote, { all: true, verbatim: true });

interface Brute { statut: number; vers: string | null; type: string; contenu: Buffer }

// `octetsMax` : ce qu'on accepte de lire de la réponse ; zéro, on ne la lit pas.
function unAppel(url: URL, methode: string, entetes: Record<string, string>, corps: string | null, signal: AbortSignal, r: Reseau, octetsMax = 0): Promise<Brute> {
  const port = Number(url.port) || 443;
  const permise = (ip: string) => (r.permettre ? r.permettre(ip, port) : estIpPublique(ip));
  const hote = url.hostname.replace(/^\[|\]$/g, '');
  if (estIp(hote) && !permise(hote)) return Promise.reject(new AppelRefuse('This URL points to a private or local address.'));
  const controler: LookupFunction = (nom, options, rendre) => {
    (r.resoudre ?? resoudreNom)(nom).then((adresses) => {
      if (!adresses.length) throw new Error(`No address found for ${nom}`);
      if (!adresses.every((a) => permise(a.address))) throw new AppelRefuse('This URL points to a private or local address.');
      if (options.all) rendre(null, adresses as never, 0);
      else rendre(null, adresses[0].address, adresses[0].family);
    }).catch((e) => rendre(e as NodeJS.ErrnoException, '', 0));
  };
  return new Promise((resolve, reject) => {
    const req = request(url, { method: methode, headers: { ...entetes, ...(corps === null ? {} : { 'Content-Length': String(Buffer.byteLength(corps)) }) }, lookup: controler, agent: false, signal, ca: r.ca }, (res) => {
      const vers = res.headers.location ?? null;
      const statut = res.statusCode ?? 0;
      const type = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      if (!octetsMax || statut !== 200) {
        res.on('error', () => {});
        res.destroy();
        resolve({ statut, vers, type, contenu: Buffer.alloc(0) });
        return;
      }
      const codage = String(res.headers['content-encoding'] ?? 'identity').toLowerCase();
      const morceaux: Buffer[] = [];
      let lus = 0;
      const refuser = (message: string) => { res.destroy(); reject(new AppelRefuse(message)); };
      if (codage !== 'identity') { res.on('error', () => {}); refuser('The answer is compressed.'); return; }
      res.on('data', (m: Buffer) => { lus += m.length; if (lus > octetsMax) refuser('The answer is too large.'); else morceaux.push(m); });
      res.on('end', () => resolve({ statut, vers, type, contenu: Buffer.concat(morceaux) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(corps ?? undefined);
  });
}

interface Envoi { methode: string; corps: string | null; entetes: Record<string, string>; octetsMax?: number }

// Suit l'adresse, redirections comprises, dans un délai total.
async function suivre(adresse: string, e: Envoi, reseau: Reseau): Promise<Brute> {
  const delai = reseau.delaiMs ?? DELAI_MS;
  const arret = new AbortController();
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const trop = new Promise<never>((_, reject) => {
    minuterie = setTimeout(() => { reject(new Error(`No answer after ${Math.round(delai / 1000)} seconds.`)); arret.abort(); }, delai);
  });
  const marcher = async (): Promise<Brute> => {
    let url = adresse, { methode, corps: envoi, entetes: tetes } = e;
    for (let n = 0; ; n++) {
      const lue = reseau.permettre ? { url } : lireAdresse(url);
      if ('erreur' in lue) throw new AppelRefuse(lue.erreur);
      const u = new URL(lue.url);
      if (u.protocol !== 'https:') throw new AppelRefuse('The URL must start with https://.');
      const r = await unAppel(u, methode, tetes, envoi, arret.signal, reseau, e.octetsMax);
      if (![301, 302, 303, 307, 308].includes(r.statut) || !r.vers) return r;
      if (n >= REDIRECTIONS_MAX) throw new Error('Too many redirects.');
      url = new URL(r.vers, u).toString();
      // Comme un navigateur : seules 307 et 308 renvoient le même contenu, les autres deviennent une simple lecture.
      if (r.statut < 307 && methode !== 'GET') {
        methode = 'GET'; envoi = null;
        tetes = { 'User-Agent': tetes['User-Agent'], Accept: '*/*' };
      }
    }
  };
  const travail = marcher();
  travail.catch(() => {}); // quand le délai gagne la course, l'abandon qui suit n'a plus de lecteur
  try {
    return await Promise.race([travail, trop]);
  } catch (err) {
    throw err instanceof AppelRefuse ? err : new Error(enClair(err as NodeJS.ErrnoException));
  } finally {
    clearTimeout(minuterie);
  }
}

export async function appelerAdresse(adresse: string, corps: string, entetes: Record<string, string> = {}, reseau: Reseau = {}): Promise<Reponse> {
  const debut = Date.now();
  const r = await suivre(adresse, { methode: 'POST', corps, entetes: { 'Content-Type': 'application/json', 'User-Agent': 'studio-webhooks/1', Accept: '*/*', ...entetes } }, reseau);
  return { statut: r.statut, ms: Date.now() - debut };
}

export interface Lecture { statut: number; type: string; contenu: Buffer }
/** Lit une page ou une image publique, jusqu'à `octetsMax` : mêmes contrôles d'adresse, aucun cookie, rien n'est envoyé. */
export async function lirePublic(adresse: string, octetsMax: number, accepter = '*/*', reseau: Reseau = {}): Promise<Lecture> {
  const { statut, type, contenu } = await suivre(adresse, { methode: 'GET', corps: null, octetsMax, entetes: { 'User-Agent': 'studio-import/1', Accept: accepter, 'Accept-Encoding': 'identity' } }, reseau);
  return { statut, type, contenu };
}

function enClair(e: NodeJS.ErrnoException): string {
  switch (e.code) {
    case 'ENOTFOUND': case 'EAI_AGAIN': return 'This domain was not found.';
    case 'ECONNREFUSED': return 'The server refused the connection.';
    case 'ECONNRESET': return 'The server closed the connection.';
    case 'CERT_HAS_EXPIRED': return 'The server’s certificate has expired.';
    case 'DEPTH_ZERO_SELF_SIGNED_CERT': case 'SELF_SIGNED_CERT_IN_CHAIN': case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE': case 'ERR_TLS_CERT_ALTNAME_INVALID':
      return 'The server’s certificate is not valid.';
    default: return (e.message || 'The call failed.').slice(0, 200);
  }
}
