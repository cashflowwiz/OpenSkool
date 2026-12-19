// La taille d'un SMS : GSM-7 (160 caractères, 153 par segment au-delà) ou UCS-2 (70, puis 67) dès qu'un caractère sort de
// l'alphabet GSM. Utilisé par l'éditeur et par l'envoi.
const BASE = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà');
// Ces caractères comptent double : ils partent avec un caractère d'échappement.
const ETENDU = new Set('^{}\\[~]|€\f');

export interface Taille { encodage: 'GSM-7' | 'UCS-2'; caracteres: number; segments: number; reste: number }

export function taille(texte: string): Taille {
  const signes = [...texte];
  const gsm = signes.every((c) => BASE.has(c) || ETENDU.has(c));
  const poids = signes.map((c) => (gsm ? (ETENDU.has(c) ? 2 : 1) : c.length));
  const caracteres = poids.reduce((a, b) => a + b, 0);
  const [seul, partie] = gsm ? [160, 153] : [70, 67];
  if (caracteres <= seul) return { encodage: gsm ? 'GSM-7' : 'UCS-2', caracteres, segments: caracteres ? 1 : 0, reste: seul - caracteres };
  // Un caractère double (ou un emoji) ne se coupe pas entre deux segments : il passe entier au suivant.
  let segments = 1, plein = 0;
  for (const p of poids) { if (plein + p > partie) { segments++; plein = 0; } plein += p; }
  return { encodage: gsm ? 'GSM-7' : 'UCS-2', caracteres, segments, reste: partie - plein };
}

// Les signes typographiques qui feraient passer tout le message en UCS-2 (deux fois plus cher) pour rien.
const SOSIES: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '“': '"', '”': '"', '„': '"', '«': '"', '»': '"',
  '–': '-', '—': '-', '−': '-', '…': '...', ' ': ' ', ' ': ' ', ' ': ' ', '​': '', '﻿': '', '\t': ' ',
};
export const lisser = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/[‘-„«»–—−…   ​﻿\t]/g, (c) => SOSIES[c] ?? c).trim();

export const LONGUEUR_MAX = 1600;

// La ligne de désinscription ajoutée aux SMS de marketing : « Reply STOP » quand l'expéditeur reçoit les réponses, sinon
// un lien. Un texte qui la porte déjà n'en reçoit pas une seconde.
export function mention(langue: 'en' | 'fr', lien: string | null): string {
  if (lien) return langue === 'fr' ? `Stop SMS : ${lien}` : `Opt out: ${lien}`;
  return langue === 'fr' ? 'Répondez STOP pour vous désinscrire' : 'Reply STOP to opt out';
}
export function avecMention(texte: string, langue: 'en' | 'fr', lien: string | null): string {
  if (!lien && /\bSTOP\b/.test(texte)) return texte;
  return `${texte}\n${mention(langue, lien)}`;
}
