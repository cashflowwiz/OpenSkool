// Quitter systeme.io : ce qui mène à un autre endroit de la même page (« #section-12 »). Le temps de la traduire, un bouton
// ou un lien garde le nom de l'élément visé ; une fois la page entière traduite, il reçoit celui du bloc qu'il est devenu.
import { ancreDe, tousLesBlocs, type Bloc } from '../tunnels/pages';
import type { Carnet } from './phrases';

const DANS_UN_TEXTE = new RegExp(`\\[((?:\\\\.|[^\\[\\]\\\\])*)\\]\\(#${ancreDe('')}([\\w-]+)\\)`, 'g');

/** `trouver` donne le bloc d'arrivée, ou null. Un bouton qui ne mène plus nulle part va au formulaire de la page : à
 *  l'étape suivante, ses visiteurs passeraient à côté. Un lien perdu laisse ses mots. */
export function raccrocher(blocs: Bloc[], trouver: (cible: string) => string | null, carnet: Carnet): Bloc[] {
  const repli = [...tousLesBlocs(blocs)].find((b) => b.type === 'optin' || b.type === 'checkout' || b.type === 'offer')?.id;
  const texte = (md: string) => md.replace(DANS_UN_TEXTE, (_, mots: string, cible: string) => {
    const id = trouver(cible);
    if (!id) carnet.noter('lien_perdu', `#${cible}`);
    return id ? `[${mots}](#${ancreDe(id)})` : mots;
  });
  const un = (b: Bloc): Bloc => {
    if (b.type === 'section') return { ...b, blocks: b.blocks.map(un) };
    if (b.type === 'columns') return { ...b, cols: b.cols.map((c) => c.map(un)) };
    if (b.type === 'text') return { ...b, md: texte(b.md) };
    if (b.type === 'faq') return { ...b, items: b.items.map((i) => ({ ...i, a: texte(i.a) })) };
    if (b.type !== 'button' || b.action !== 'block') return b;
    const { block, ...reste } = b, id = block ? trouver(block) : null;
    if (block && !id) carnet.noter('bouton_lien', b.label || undefined);
    return id ?? repli ? { ...reste, block: id ?? repli } : { ...reste, action: 'next' };
  };
  return blocs.map(un);
}
