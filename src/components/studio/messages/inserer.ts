// Écrire dans un champ de texte depuis un bouton : la sélection est remplacée, et Annuler (Cmd+Z) marche.
export type ChampTexte = HTMLInputElement | HTMLTextAreaElement;

export function inserer(champ: ChampTexte, texte: string, choisir?: [number, number]): void {
  const debut = champ.selectionStart ?? champ.value.length;
  champ.focus();
  if (!document.execCommand('insertText', false, texte)) {
    champ.setRangeText(texte, debut, champ.selectionEnd ?? debut, 'end');
    champ.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (choisir) champ.setSelectionRange(debut + choisir[0], debut + choisir[1]);
}
