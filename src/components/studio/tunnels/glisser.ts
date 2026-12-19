'use client';
// Glisser un bloc dans l'éditeur : à la souris ou au stylet (au doigt, le geste reste celui du défilement). Un simple clic
// n'est jamais pris pour un glissement : il faut quelques pixels. Échap annule. Pendant le geste rien ne se redessine
// dans la page : seules la ligne d'insertion et l'étiquette suivent le pointeur.
//
// Le geste ne finit que sur un relâchement, Échap ou l'abandon du navigateur. Ni un mouvement qui n'annonce pas de bouton
// enfoncé (des pilotes et des outils de souris ou de pavé tactile les envoient ainsi), ni la fenêtre qui perd la main (une
// dictée, une notification) ne l'arrêtent : le bloc tomberait sans un mot.
import { useCallback, useEffect, useRef, useState, type PointerEvent as PointeurReact, type RefObject } from 'react';
import type { Tenu } from '@/lib/studio/tunnels/edition';
import type { Page, TypeBloc } from '@/lib/studio/tunnels/pages';
import { vitesseDefilement, viser, zoneDe, type Cible, type Rect, type Zone } from '@/lib/studio/tunnels/depot';

const SEUIL = 5;

/** Les places de l'aperçu (data-place, posé par Rendu), mesurées depuis le coin du cadre. */
function mesurer(cadre: HTMLElement): Zone[] {
  const o = cadre.getBoundingClientRect();
  const r = (e: Element): Rect => { const x = e.getBoundingClientRect(); return { gauche: x.left - o.left, droite: x.right - o.left, haut: x.top - o.top, bas: x.bottom - o.top }; };
  return [...cadre.querySelectorAll<HTMLElement>('[data-place]')].map((e) => {
    const place = e.dataset.place!, porteur = place === 'page' ? null : e.closest('[data-bloc]');
    return zoneDe({
      place, rect: r(e), bloc: porteur && r(porteur), colonnes: place.includes(':') ? [...e.parentElement!.children].map(r) : [],
      blocs: [...e.children].flatMap((x) => { const b = x.firstElementChild as HTMLElement | null; return b?.dataset.bloc ? [{ id: b.dataset.bloc, ...r(b) }] : []; }),
    });
  });
}

export function useGlisser({ scene, cadre, page, lacher }: {
  scene: RefObject<HTMLElement | null>; cadre: RefObject<HTMLElement | null>; page: Page; lacher: (tenu: Tenu, c: Cible) => void;
}) {
  const ligne = useRef<HTMLDivElement>(null), etiquette = useRef<HTMLDivElement>(null);
  const [enMain, setEnMain] = useState<TypeBloc | null>(null);
  const vif = useRef({ page, lacher });
  vif.current = { page, lacher };
  const fin = useRef<(() => void) | null>(null);
  useEffect(() => () => fin.current?.(), []);

  const saisir = useCallback((e: PointeurReact, tenu: Tenu, type: TypeBloc, source: HTMLElement) => {
    if (e.pointerType === 'touch' || e.button !== 0 || e.ctrlKey || !scene.current) return;
    fin.current?.(); // un geste dont le relâchement ne nous est jamais parvenu
    const s = scene.current, pointeur = e.pointerId, x0 = e.clientX, y0 = e.clientY;
    let x = x0, y = y0, etat: 'pret' | 'glisse' | 'annule' = 'pret';
    let zones: Zone[] = [], taille = '', cible: Cible | null = null, trame = 0, avant = 0, reste = 0;

    const situer = () => {
      const c = cadre.current, l = ligne.current;
      if (!c) return;
      const b = s.getBoundingClientRect(), o = c.getBoundingClientRect(), t = `${o.width}:${o.height}`;
      // Une image qui finit de charger pousse les blocs : on remesure.
      if (t !== taille) { taille = t; zones = mesurer(c); }
      cible = x >= b.left && x <= b.right && y >= b.top && y <= b.bottom ? viser(vif.current.page, tenu, zones, x - o.left, y - o.top) : null;
      if (l) { l.hidden = !cible; if (cible) { l.style.top = `${cible.y}px`; l.style.left = `${cible.gauche}px`; l.style.width = `${cible.largeur}px`; } }
      if (etiquette.current) { etiquette.current.style.transform = `translate(${x + 14}px, ${y + 12}px)`; etiquette.current.toggleAttribute('data-sans-place', !cible); }
    };
    const suivre = (t: number) => {
      const b = s.getBoundingClientRect();
      const v = x >= b.left && x <= b.right ? vitesseDefilement(y, Math.max(0, b.top), Math.min(window.innerHeight, b.bottom)) : 0;
      reste = v ? reste + (v * Math.min(50, avant ? t - avant : 16)) / 1000 : 0;
      avant = t;
      const pas = Math.trunc(reste);
      if (pas) { s.scrollTop += pas; reste -= pas; }
      situer();
      trame = requestAnimationFrame(suivre);
    };
    const partir = () => {
      etat = 'glisse';
      // Le pointeur reste à nous même hors de la fenêtre ; s'il n'existe déjà plus, le prochain mouvement le dira.
      try { s.setPointerCapture(pointeur); } catch { /* idem */ }
      getSelection()?.removeAllRanges();
      document.documentElement.classList.add('ed-glisse');
      source.setAttribute('data-tenu', '');
      setEnMain(type);
      trame = requestAnimationFrame(suivre);
    };
    const poserTout = () => {
      cancelAnimationFrame(trame);
      document.documentElement.classList.remove('ed-glisse');
      source.removeAttribute('data-tenu');
      setEnMain(null);
    };
    // Échap : plus rien ne suit, mais on attend que le bouton se relève, pour que ce clic-là ne choisisse rien.
    const annuler = () => { if (etat === 'glisse') { etat = 'annule'; poserTout(); } };
    const terminer = () => {
      for (const [n, f, o] of ecoutes) window.removeEventListener(n, f as EventListener, o);
      fin.current = null;
      if (etat === 'glisse') poserTout();
      if (etat !== 'pret') {
        // Le navigateur envoie un clic juste après : il ne doit ni choisir le bloc, ni en ajouter un second.
        const avaler = (c: Event) => { c.preventDefault(); c.stopImmediatePropagation(); };
        window.addEventListener('click', avaler, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', avaler, { capture: true }), 50);
      }
    };
    const bouger = (m: PointerEvent) => {
      if (m.pointerId !== pointeur) return;
      x = m.clientX; y = m.clientY;
      if (etat === 'pret' && Math.hypot(x - x0, y - y0) >= SEUIL) partir();
    };
    const lever = (m: PointerEvent) => {
      if (m.pointerId !== pointeur) return;
      x = m.clientX; y = m.clientY;
      if (etat === 'glisse') situer();
      const c = etat === 'glisse' ? cible : null;
      terminer();
      if (c) vif.current.lacher(tenu, c);
    };
    const abandon = (m: PointerEvent) => { if (m.pointerId === pointeur) terminer(); };
    // Le bouton se renfonce : le relâchement d'avant s'est perdu, ce geste-là est fini.
    const reprise = (m: PointerEvent) => { if (m.pointerId === pointeur && m.button === 0) terminer(); };
    const touche = (k: KeyboardEvent) => {
      if (etat !== 'glisse') return;
      // Annuler ou enregistrer au clavier au milieu du geste changerait la page sous le bloc tenu.
      if (k.key !== 'Escape' && !((k.metaKey || k.ctrlKey) && /^[zys]$/i.test(k.key))) return;
      k.preventDefault(); k.stopImmediatePropagation();
      if (k.key === 'Escape') annuler();
    };
    const interdire = (d: Event) => d.preventDefault(); // le glisser du navigateur (une image, un lien) prendrait le pointeur
    const ecoutes: [string, (e: never) => void, AddEventListenerOptions?][] = [
      ['pointermove', bouger, { capture: true }], ['pointerup', lever, { capture: true }], ['pointercancel', abandon, { capture: true }],
      ['pointerdown', reprise, { capture: true }], ['dragstart', interdire, { capture: true }], ['keydown', touche, { capture: true }],
    ];
    for (const [n, f, o] of ecoutes) window.addEventListener(n, f as EventListener, o);
    fin.current = terminer;
  }, [scene, cadre]);

  return { saisir, enMain, ligne, etiquette };
}
