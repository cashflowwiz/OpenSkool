// Un nom écrit dans n'importe quel alphabet européen, en lettres latines simples : les adresses et les clés en viennent.
// Les autres écritures (chinois, arabe, hindi…) ne s'y prêtent pas : leurs caractères restent, et celui qui appelle les ôte.

/** Les lettres qui ne sont pas une lettre simple et son accent, chacune suivie de ce qu'elle devient. */
export const LETTRES = 'đd ðd łl øo ıi ßss æae œoe þth ħh аa бb вv гg ґg дd еe ёyo єye жzh зz иi іi їyi йy кk лl мm нn оo пp рr сs тt уu фf хkh цts чch шsh щshch ъ ыy ь эe юyu яya';
const SIMPLES = new Map(LETTRES.split(' ').map((x) => [x[0], x.slice(1)]));

/** « Łódź » devient lodz, « Été » ete, « Моя школа » moya shkola. */
export function enLettresSimples(s: string): string {
  return Array.from(s.toLowerCase().normalize('NFC'), (c) => SIMPLES.get(c) ?? c).join('').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
