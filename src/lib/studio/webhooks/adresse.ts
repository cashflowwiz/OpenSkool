// Les adresses qu'on a le droit d'appeler depuis le serveur : https, et jamais le serveur lui-même ni son réseau.
// Sans import serveur : l'éditeur s'en sert aussi pour signaler une adresse refusée avant l'enregistrement.

function ipv4(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  return o.every((n) => n <= 255) ? o : null;
}

// Les huit groupes d'une adresse IPv6, forme « ::ffff:1.2.3.4 » comprise.
function ipv6(ip: string): number[] | null {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const fin = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (fin) {
    const o = ipv4(fin[2]);
    if (!o) return null;
    s = `${fin[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const lire = (p: string) => (p ? p.split(':') : []);
  const avant = lire(parts[0]), apres = parts.length === 2 ? lire(parts[1]) : [];
  const trou = 8 - avant.length - apres.length;
  if (parts.length === 2 ? trou < 1 : trou !== 0) return null;
  const groupes = [...avant, ...Array<string>(parts.length === 2 ? trou : 0).fill('0'), ...apres];
  if (!groupes.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groupes.map((g) => parseInt(g, 16));
}

function v4Publique([a, b, c]: number[]): boolean {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // réseau d'opérateur
  if (a === 169 && b === 254) return false; // adresses locales et métadonnées des hébergeurs
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

// Vrai seulement pour une adresse joignable sur l'internet public. Tout ce qui n'est pas reconnu est refusé.
export function estIpPublique(ip: string): boolean {
  const v4 = ipv4(ip);
  if (v4) return v4Publique(v4);
  const g = ipv6(ip);
  if (!g) return false;
  const embarquee = (h: number, l: number) => v4Publique([h >> 8, h & 255, l >> 8, l & 255]);
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return embarquee(g[6], g[7]);
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return embarquee(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return embarquee(g[1], g[2]); // 6to4
  if ((g[0] & 0xe000) !== 0x2000) return false; // hors de 2000::/3 : local, lien, multidiffusion…
  if (g[0] === 0x2001 && (g[1] < 0x200 || g[1] === 0xdb8)) return false; // Teredo, réservées, documentation
  if (g[0] === 0x3fff && g[1] < 0x1000) return false; // documentation
  return true;
}

export const estIp = (h: string): boolean => Boolean(ipv4(h) || (h.includes(':') && ipv6(h)));

const NOMS_LOCAUX = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|localdomain|home\.arpa|arpa)$/;

// Lit une adresse saisie. La résolution du nom se contrôle au moment de l'appel (appel.ts) : elle peut changer.
export function lireAdresse(v: unknown): { url: string } | { erreur: string } {
  if (typeof v !== 'string' || !v.trim()) return { erreur: 'Enter the URL to call.' };
  if (v.length > 1000) return { erreur: 'This URL is too long.' };
  let u: URL;
  try { u = new URL(v.trim()); } catch { return { erreur: 'This URL is not valid. It should look like https://example.com/hook.' }; }
  if (u.protocol !== 'https:') return { erreur: 'The URL must start with https://.' };
  if (u.username || u.password) return { erreur: 'Remove the user name and password from the URL.' };
  const hote = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (estIp(hote) ? !estIpPublique(hote) : !hote.includes('.') || NOMS_LOCAUX.test(hote)) {
    return { erreur: 'This URL points to a private or local address. Use a public one.' };
  }
  u.hash = '';
  return { url: u.toString() };
}
