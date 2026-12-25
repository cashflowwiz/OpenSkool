// Un numéro au format international (E.164), seul format accepté par Twilio. Chaque pays écrit les siens à sa façon : le zéro du
// début tombe en France et reste en Côte d'Ivoire, la Russie met un 8 devant. libphonenumber connaît ces règles.
import 'server-only';
import { isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';
import { PAYS } from './tunnels/pays';

/** Le pays, par son code (« FR ») ou par son indicatif (« +33 »). */
function codeDe(pays?: string | null): CountryCode | undefined {
  const s = pays?.trim().toUpperCase() ?? '', indicatif = s.replace(/\D/g, '').replace(/^00/, '');
  const code = PAYS.find((p) => p.indicatif === indicatif)?.code ?? s;
  return isSupportedCountry(code) ? code : undefined;
}
const lire = (s: string, defaultCountry?: CountryCode) => parsePhoneNumberFromString(s, { extract: false, defaultCountry });

/** Un numéro sans indicatif (06…) n'est accepté qu'avec son pays : jamais un pays supposé. */
export function normaliserTelephone(v: unknown, pays?: string | null): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/^00/, '+'), n = lire(s, codeDe(pays));
  // Tapé avec l'indicatif de ce pays, sans son « + » : 4915123456789 en Allemagne.
  const entier = n && /^[1-9]/.test(s) ? lire(`+${s}`) : undefined;
  if (entier?.isValid() && entier.countryCallingCode === n?.countryCallingCode) return entier.number;
  return n?.isPossible() ? n.number : null;
}

/** Un numéro venu d'un fichier ou d'un autre compte. Beaucoup y perdent leur « + » (33612345678), d'autres n'ont jamais eu d'indicatif.
 *  Quand les deux lectures donnent deux vrais numéros, aucune ne l'emporte : un SMS partirait chez quelqu'un d'autre. */
export function telephoneImporte(v: unknown, pays?: string | null): string | null {
  const s = typeof v === 'string' ? v.trim() : '', entier = /^[1-9]/.test(s) ? lire(`+${s}`) : undefined;
  if (!entier?.isValid()) return normaliserTelephone(s, pays);
  const local = lire(s, codeDe(pays) ?? 'US');
  return local?.isValid() && local.number !== entier.number ? null : entier.number;
}
