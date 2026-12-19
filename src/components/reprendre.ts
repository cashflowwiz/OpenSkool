// Ce qui est tapé, coché ou rempli par le navigateur avant que la page soit prête (réseau lent). React le laisse à
// l'écran en prenant la main, puis l'efface au premier changement : l'état du formulaire ne le connaît pas. Posé en
// `ref` sur un champ tenu par un état et présent dès le premier affichage, ceci le donne à l'état.
type Champ = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Un texte ou une liste. `connu` est ce que l'état contient. */
export const reprendre = (connu: string, poser: (v: string) => void) => (e: Champ | null): void => {
  if (e && e.value !== connu) poser(e.value);
};

/** Une case ou un rond. Un rond qui n'est plus coché ne dit rien : c'est son voisin qui parle. */
export const reprendreCoche = (coche: boolean, poser: (oui: boolean) => void) => (e: HTMLInputElement | null): void => {
  if (e && e.checked !== coche && (e.checked || e.type === 'checkbox')) poser(e.checked);
};
