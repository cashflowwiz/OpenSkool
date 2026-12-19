// Sur téléphone, une barre d'onglets défile : l'onglet ouvert se met au milieu au lieu de rester hors de vue.
export function montrerActif(barre: HTMLElement | null, choix: string) {
  const a = barre?.querySelector<HTMLElement>(choix);
  if (barre && a) barre.scrollLeft += a.getBoundingClientRect().left - barre.getBoundingClientRect().left - (barre.clientWidth - a.clientWidth) / 2;
}
