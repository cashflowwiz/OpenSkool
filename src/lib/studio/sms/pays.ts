// Le pays d'un numéro international et ses fuseaux, d'après l'indicatif. Un indicatif partagé (+1, +7…) est départagé par
// les chiffres qui suivent ; un numéro qu'on ne sait pas placer n'a pas de pays : il suit la règle générale.
// Un pays à plusieurs fuseaux donne ses deux extrêmes : un SMS doit tomber dans les heures permises des deux côtés.

export interface Lieu { pays: string | null; zones: string[] }

const INDICATIFS: Record<string, [string, ...string[]]> = {
  '20': ['EG', 'Africa/Cairo'], '27': ['ZA', 'Africa/Johannesburg'], '30': ['GR', 'Europe/Athens'], '31': ['NL', 'Europe/Amsterdam'], '32': ['BE', 'Europe/Brussels'],
  '33': ['FR', 'Europe/Paris'], '34': ['ES', 'Europe/Madrid', 'Atlantic/Canary'], '36': ['HU', 'Europe/Budapest'], '39': ['IT', 'Europe/Rome'], '40': ['RO', 'Europe/Bucharest'],
  '41': ['CH', 'Europe/Zurich'], '43': ['AT', 'Europe/Vienna'], '44': ['GB', 'Europe/London'], '45': ['DK', 'Europe/Copenhagen'], '46': ['SE', 'Europe/Stockholm'],
  '47': ['NO', 'Europe/Oslo'], '48': ['PL', 'Europe/Warsaw'], '49': ['DE', 'Europe/Berlin'], '51': ['PE', 'America/Lima'], '52': ['MX', 'America/Cancun', 'America/Tijuana'],
  '54': ['AR', 'America/Argentina/Buenos_Aires'], '55': ['BR', 'America/Sao_Paulo', 'America/Manaus'], '56': ['CL', 'America/Santiago'], '57': ['CO', 'America/Bogota'],
  '58': ['VE', 'America/Caracas'], '60': ['MY', 'Asia/Kuala_Lumpur'], '61': ['AU', 'Australia/Sydney', 'Australia/Perth'], '62': ['ID', 'Asia/Jayapura', 'Asia/Jakarta'],
  '63': ['PH', 'Asia/Manila'], '64': ['NZ', 'Pacific/Auckland'], '65': ['SG', 'Asia/Singapore'], '66': ['TH', 'Asia/Bangkok'], '81': ['JP', 'Asia/Tokyo'], '82': ['KR', 'Asia/Seoul'],
  '84': ['VN', 'Asia/Ho_Chi_Minh'], '86': ['CN', 'Asia/Shanghai'], '90': ['TR', 'Europe/Istanbul'], '91': ['IN', 'Asia/Kolkata'], '92': ['PK', 'Asia/Karachi'], '94': ['LK', 'Asia/Colombo'],
  '212': ['MA', 'Africa/Casablanca'], '213': ['DZ', 'Africa/Algiers'], '216': ['TN', 'Africa/Tunis'], '218': ['LY', 'Africa/Tripoli'], '221': ['SN', 'Africa/Dakar'], '223': ['ML', 'Africa/Bamako'],
  '224': ['GN', 'Africa/Conakry'], '225': ['CI', 'Africa/Abidjan'], '226': ['BF', 'Africa/Ouagadougou'], '227': ['NE', 'Africa/Niamey'], '228': ['TG', 'Africa/Lome'], '229': ['BJ', 'Africa/Porto-Novo'],
  '230': ['MU', 'Indian/Mauritius'], '233': ['GH', 'Africa/Accra'], '234': ['NG', 'Africa/Lagos'], '235': ['TD', 'Africa/Ndjamena'], '237': ['CM', 'Africa/Douala'], '241': ['GA', 'Africa/Libreville'],
  '242': ['CG', 'Africa/Brazzaville'], '243': ['CD', 'Africa/Lubumbashi', 'Africa/Kinshasa'], '250': ['RW', 'Africa/Kigali'], '251': ['ET', 'Africa/Addis_Ababa'], '254': ['KE', 'Africa/Nairobi'],
  '255': ['TZ', 'Africa/Dar_es_Salaam'], '256': ['UG', 'Africa/Kampala'], '260': ['ZM', 'Africa/Lusaka'], '261': ['MG', 'Indian/Antananarivo'], '263': ['ZW', 'Africa/Harare'],
  '351': ['PT', 'Europe/Lisbon', 'Atlantic/Azores'], '352': ['LU', 'Europe/Luxembourg'], '353': ['IE', 'Europe/Dublin'], '354': ['IS', 'Atlantic/Reykjavik'], '355': ['AL', 'Europe/Tirane'],
  '356': ['MT', 'Europe/Malta'], '357': ['CY', 'Asia/Nicosia'], '358': ['FI', 'Europe/Helsinki'], '359': ['BG', 'Europe/Sofia'], '370': ['LT', 'Europe/Vilnius'], '371': ['LV', 'Europe/Riga'],
  '372': ['EE', 'Europe/Tallinn'], '373': ['MD', 'Europe/Chisinau'], '374': ['AM', 'Asia/Yerevan'], '376': ['AD', 'Europe/Andorra'], '377': ['MC', 'Europe/Monaco'], '380': ['UA', 'Europe/Kiev'],
  '381': ['RS', 'Europe/Belgrade'], '382': ['ME', 'Europe/Podgorica'], '385': ['HR', 'Europe/Zagreb'], '386': ['SI', 'Europe/Ljubljana'], '387': ['BA', 'Europe/Sarajevo'], '389': ['MK', 'Europe/Skopje'],
  '420': ['CZ', 'Europe/Prague'], '421': ['SK', 'Europe/Bratislava'], '423': ['LI', 'Europe/Vaduz'],
  '501': ['BZ', 'America/Belize'], '502': ['GT', 'America/Guatemala'], '503': ['SV', 'America/El_Salvador'], '504': ['HN', 'America/Tegucigalpa'], '505': ['NI', 'America/Managua'],
  '506': ['CR', 'America/Costa_Rica'], '507': ['PA', 'America/Panama'], '508': ['PM', 'America/Miquelon'], '509': ['HT', 'America/Port-au-Prince'], '590': ['GP', 'America/Guadeloupe'],
  '591': ['BO', 'America/La_Paz'], '593': ['EC', 'America/Guayaquil'], '594': ['GF', 'America/Cayenne'], '595': ['PY', 'America/Asuncion'], '596': ['MQ', 'America/Martinique'],
  '598': ['UY', 'America/Montevideo'], '687': ['NC', 'Pacific/Noumea'], '689': ['PF', 'Pacific/Tahiti'], '852': ['HK', 'Asia/Hong_Kong'], '853': ['MO', 'Asia/Macau'], '855': ['KH', 'Asia/Phnom_Penh'],
  '880': ['BD', 'Asia/Dhaka'], '886': ['TW', 'Asia/Taipei'], '961': ['LB', 'Asia/Beirut'], '962': ['JO', 'Asia/Amman'], '965': ['KW', 'Asia/Kuwait'], '966': ['SA', 'Asia/Riyadh'],
  '968': ['OM', 'Asia/Muscat'], '971': ['AE', 'Asia/Dubai'], '972': ['IL', 'Asia/Jerusalem'], '973': ['BH', 'Asia/Bahrain'], '974': ['QA', 'Asia/Qatar'], '977': ['NP', 'Asia/Kathmandu'],
  '994': ['AZ', 'Asia/Baku'], '995': ['GE', 'Asia/Tbilisi'], '998': ['UZ', 'Asia/Tashkent'],
  // La Réunion et Mayotte partagent le 262 : 639 pour Mayotte.
  '262': ['RE', 'Indian/Reunion'], '262639': ['YT', 'Indian/Mayotte'], '262269': ['YT', 'Indian/Mayotte'],
};

// Le +1 : les zones du Canada et des Caraïbes, par leurs trois chiffres ; le reste du plan nord-américain est aux États-Unis.
const CANADA = '204 226 236 249 250 257 263 289 306 343 354 365 367 368 382 387 403 416 418 428 431 437 438 450 460 468 474 506 514 519 548 579 581 584 587 604 613 639 647 672 683 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905 942'.split(' ');
const CARAIBES: Record<string, [string, string]> = {
  242: ['BS', 'America/Nassau'], 246: ['BB', 'America/Barbados'], 264: ['AI', 'America/Anguilla'], 268: ['AG', 'America/Antigua'], 284: ['VG', 'America/Tortola'], 340: ['VI', 'America/St_Thomas'],
  345: ['KY', 'America/Cayman'], 441: ['BM', 'Atlantic/Bermuda'], 473: ['GD', 'America/Grenada'], 649: ['TC', 'America/Grand_Turk'], 658: ['JM', 'America/Jamaica'], 664: ['MS', 'America/Montserrat'],
  670: ['MP', 'Pacific/Saipan'], 671: ['GU', 'Pacific/Guam'], 684: ['AS', 'Pacific/Pago_Pago'], 721: ['SX', 'America/Lower_Princes'], 758: ['LC', 'America/St_Lucia'], 767: ['DM', 'America/Dominica'],
  784: ['VC', 'America/St_Vincent'], 787: ['PR', 'America/Puerto_Rico'], 809: ['DO', 'America/Santo_Domingo'], 829: ['DO', 'America/Santo_Domingo'], 849: ['DO', 'America/Santo_Domingo'],
  868: ['TT', 'America/Port_of_Spain'], 869: ['KN', 'America/St_Kitts'], 876: ['JM', 'America/Jamaica'], 939: ['PR', 'America/Puerto_Rico'],
};
// Les numéros du +1 sans lieu : gratuits, surtaxés, personnels.
const SANS_LIEU = new Set(('800 833 844 855 866 877 888 900 500 521 522 523 524 525 526 527 528 529 532 533 535 538 542 543 544 545 546 547 549 550 552 553 554 556 566 569 577 578 588 589').split(' '));

export function lieuDe(telephone: string): Lieu {
  const n = telephone.replace(/^\+/, '');
  if (n.startsWith('1')) {
    const z = n.slice(1, 4);
    if (CANADA.includes(z)) return { pays: 'CA', zones: ['America/St_Johns', 'America/Vancouver'] };
    if (CARAIBES[z]) return { pays: CARAIBES[z][0], zones: [CARAIBES[z][1]] };
    if (SANS_LIEU.has(z) || !/^[2-9]\d\d$/.test(z)) return { pays: null, zones: [] };
    if (z === '907') return { pays: 'US', zones: ['America/Anchorage'] };
    if (z === '808') return { pays: 'US', zones: ['Pacific/Honolulu'] };
    return { pays: 'US', zones: ['America/New_York', 'America/Los_Angeles'] };
  }
  // Le +7 : 6 et 7 pour le Kazakhstan, le reste en Russie.
  if (n.startsWith('7')) return /^7[67]/.test(n) ? { pays: 'KZ', zones: ['Asia/Almaty'] } : { pays: 'RU', zones: ['Asia/Yekaterinburg', 'Europe/Moscow'] };
  for (const l of [6, 3, 2]) {
    const i = INDICATIFS[n.slice(0, l)];
    if (i) return { pays: i[0], zones: i.slice(1) };
  }
  return { pays: null, zones: [] };
}

export const PAYS: string[] = [...new Set([...Object.values(INDICATIFS).map((x) => x[0]), 'US', 'CA', 'RU', 'KZ', ...Object.values(CARAIBES).map((x) => x[0])])];

const noms = new Intl.DisplayNames('en', { type: 'region' });
export const nomPays = (iso: string): string => { try { return noms.of(iso) ?? iso; } catch { return iso; } };

const FRANCOPHONES = new Set(['FR', 'GP', 'MQ', 'GF', 'RE', 'YT', 'PM', 'NC', 'PF', 'MC']);
export const langueDe = (pays: string | null): 'en' | 'fr' => (pays && FRANCOPHONES.has(pays) ? 'fr' : 'en');
