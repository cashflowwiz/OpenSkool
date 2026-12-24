'use client';
// L'éditeur de page : l'aperçu au centre (le même rendu que la page publique), les réglages sur le côté.
//
// Rien ne se perd : chaque changement part en brouillon (funnel_steps.draft) une seconde après la dernière frappe, et
// une copie reste dans le navigateur tant que le serveur n'a pas répondu. La page en ligne ne change qu'avec « Save ».
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import Link from 'next/link';
import type { Champ } from '@/lib/studio/contacts-outils/champs';
import type { PrixAffiche, Version } from '@/lib/studio/tunnels/etapes';
import { deplacer, deposer, dupliquer, envoyer, inserer, modifier, ouAjouter, places, positionDe, peutAller, retirer, type Place, type Tenu } from '@/lib/studio/tunnels/edition';
import type { Cible } from '@/lib/studio/tunnels/depot';
import { annuler, debuter, poser, refaire } from '@/lib/studio/tunnels/historique';
import { contient, NOMS_BLOC, nouveauBloc, partiesDe, trouverBloc, TYPES_BLOC, type Bloc, type Page, type TypeBloc } from '@/lib/studio/tunnels/pages';
import { abandonnerBrouillon, apercuVente, listerVersions, ouvrirVersion, sauverBrouillon, sauverPage } from '@/app/studio/tunnels/actions';
import { Externe } from '@/components/icones';
import Rendu, { type ContexteRendu } from './Rendu';
import IconeBloc from './IconeBloc';
import { useGlisser } from './glisser';
import ReglagesBloc, { ReglagesStyle, type OutilsBloc } from './ReglagesBloc';
import './editeur.css';
import Retour from '@/components/Retour';

export interface PropsEditeur {
  etapeId: string; nom: string; genre: string; publiee: boolean;
  /** L'adresse publique de l'étape, celles du tunnel et de ses réglages dans le studio. */
  chemin: string; retour: { href: string; nom: string }; reglages: string;
  page: Page; brouillon: Page | null;
  etapes: { id: string; nom: string; publiee: boolean; chemin: string }[];
  suivante: string | null;
  champs: Champ[]; prix: PrixAffiche[]; prixChoisi: boolean; delaiJours: number | null; maintenant: number;
  /** Le bon de commande, les boutons d'offre ou la commande payée, rendus au serveur. */
  vente: ReactNode;
}
type Onglet = 'add' | 'block' | 'style' | 'history';
type Etat = 'jour' | 'attente' | 'garde' | 'echec';
const ETATS: Record<Etat, string> = { jour: 'Saved', attente: 'Saving draft…', garde: 'Draft saved', echec: 'Draft not saved yet' };
const cleLocale = (id: string) => `tunnel-page:${id}`;
const local = {
  lire(id: string): string | null { try { return localStorage.getItem(cleLocale(id)); } catch { return null; } },
  poser(id: string, v: string): void { try { localStorage.setItem(cleLocale(id), v); } catch { /* mémoire pleine ou refusée : le brouillon du serveur suffit */ } },
  oter(id: string): void { try { localStorage.removeItem(cleLocale(id)); } catch { /* idem */ } },
};

// La dernière version confirmée par le serveur pendant cette visite. Le bouton « retour » du navigateur rend la page du
// studio telle qu'elle était : sans ceci, l'éditeur rouvrirait un vieux brouillon et l'enregistrerait par-dessus le neuf.
const confirmees = new Map<string, { a: number; page: string; enLigne: string }>();

export default function Editeur(p: PropsEditeur) {
  const [connue] = useState(() => { const c = confirmees.get(p.etapeId); return c && c.a > p.maintenant ? c : null; });
  const [h, setH] = useState(() => debuter(connue ? JSON.parse(connue.page) as Page : p.brouillon ?? p.page));
  const page = h.page;
  const [choisi, setChoisi] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Onglet>('add');
  const [lieu, setLieu] = useState<Place | null>(null);
  const [telephone, setTelephone] = useState(false);
  const [enLigne, setEnLigne] = useState(() => connue?.enLigne ?? JSON.stringify(p.page));
  const [etat, setEtat] = useState<Etat>((connue ? connue.page !== connue.enLigne : p.brouillon) ? 'garde' : 'jour');
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enregistre, setEnregistre] = useState(false);
  const [retrouvee, setRetrouvee] = useState<Page | null>(null);
  const cadre = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);

  const brut = useMemo(() => JSON.stringify(page), [page]);
  const modifiee = brut !== enLigne;
  const bloc = choisi ? trouverBloc(page, choisi) : null;

  const changer = useCallback((f: (p: Page) => Page, cle: string | null = null) => { setMessage(null); setH((x) => poser(x, f(x.page), cle)); }, []);

  // ── Brouillon ─────────────────────────────────────────────────────────────────────────────────────────────
  const dernier = useRef(brut); // ce que le serveur a déjà
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enCours = useRef(brut);
  enCours.current = brut;
  const ligne = useRef(enLigne);
  ligne.current = enLigne;
  const garder = useCallback(async (texte: string) => {
    let a: string | null = null;
    try { a = await sauverBrouillon(p.etapeId, JSON.parse(texte)); } catch { /* hors ligne : la copie locale reste */ }
    const ok = a !== null;
    if (a) { dernier.current = texte; confirmees.set(p.etapeId, { a: Date.parse(a), page: texte, enLigne: ligne.current }); }
    if (enCours.current !== texte) return; // une frappe plus récente a déjà son propre envoi
    if (ok) local.oter(p.etapeId);
    setEtat(ok ? 'garde' : 'echec');
  }, [p.etapeId]);

  useEffect(() => {
    if (brut === dernier.current || enregistre) return;
    local.poser(p.etapeId, brut);
    setEtat('attente');
    minuterie.current = setTimeout(() => { minuterie.current = null; void garder(brut); }, 1000);
    return () => { if (minuterie.current) { clearTimeout(minuterie.current); minuterie.current = null; } };
  }, [brut, enregistre, garder, p.etapeId]);

  // Un envoi raté se retente, et part tout de suite au retour du réseau.
  useEffect(() => {
    if (etat !== 'echec') return;
    const retenter = () => void garder(enCours.current);
    const t = setInterval(retenter, 10_000);
    window.addEventListener('online', retenter);
    return () => { clearInterval(t); window.removeEventListener('online', retenter); };
  }, [etat, garder]);

  // Quitter la page pendant l'attente : le navigateur prévient ; par un lien du studio, le brouillon part aussitôt.
  useEffect(() => {
    if (etat !== 'attente' && etat !== 'echec') return;
    const avant = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avant);
    return () => window.removeEventListener('beforeunload', avant);
  }, [etat]);
  useEffect(() => () => { if (enCours.current !== dernier.current) void garder(enCours.current); }, [garder]);

  // Une copie locale d'une visite coupée avant l'envoi.
  const depart = useRef(brut);
  useEffect(() => {
    const t = local.lire(p.etapeId);
    if (!t) return;
    if (t === depart.current) { local.oter(p.etapeId); return; }
    try { setRetrouvee(JSON.parse(t) as Page); } catch { local.oter(p.etapeId); }
  }, [p.etapeId]);

  // ── Enregistrer ───────────────────────────────────────────────────────────────────────────────────────────
  const enregistrer = useCallback(async () => {
    const envoye = enCours.current;
    setEnregistre(true);
    setMessage(null);
    try {
      const r = await sauverPage(p.etapeId, JSON.parse(envoye));
      if (r.ok) {
        dernier.current = envoye;
        confirmees.set(p.etapeId, { a: r.a, page: envoye, enLigne: envoye });
        setEnLigne(envoye);
        if (enCours.current === envoye) { local.oter(p.etapeId); setEtat('jour'); }
        setMessage({ ok: true, texte: p.publiee ? 'Saved. The page is online.' : 'Saved. Publish the step to put it online.' });
      } else {
        setMessage({ ok: false, texte: r.erreur });
        if (r.bloc) { setChoisi(r.bloc); setOnglet('block'); }
      }
    } catch { setMessage({ ok: false, texte: 'Not saved: check your connection and try again.' }); }
    setEnregistre(false);
  }, [p.etapeId, p.publiee]);

  const abandonner = async () => {
    const base = JSON.parse(enLigne) as Page;
    setChoisi(null);
    changer(() => base);
    dernier.current = enLigne;
    try { confirmees.set(p.etapeId, { a: await abandonnerBrouillon(p.etapeId), page: enLigne, enLigne }); local.oter(p.etapeId); setEtat('jour'); } catch { dernier.current = ''; setEtat('echec'); }
  };

  // ── Clavier ───────────────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const touche = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); setMessage(null); setH(e.shiftKey ? refaire : annuler); }
      else if (k === 'y') { e.preventDefault(); setH(refaire); }
      else if (k === 's') { e.preventDefault(); if (enCours.current !== enLigne) void enregistrer(); }
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [enregistrer, enLigne]);

  // ── Choix d'un bloc ───────────────────────────────────────────────────────────────────────────────────────
  const prendre = useCallback((b: Bloc, cible: Element | null) => {
    setChoisi(b.id);
    // Un clic dans une colonne vide : c'est là qu'on veut ajouter.
    const colonne = b.type === 'columns' ? cible?.closest('.tp-colonne') : null;
    if (colonne?.parentElement) { setLieu(`${b.id}:${[...colonne.parentElement.children].indexOf(colonne)}`); setOnglet('add'); } else { setLieu(null); setOnglet('block'); }
  }, []);
  const montrer = (id: string) => requestAnimationFrame(() => requestAnimationFrame(() => cadre.current?.querySelector(`[data-bloc="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })));
  const envelopper = useCallback((b: Bloc, contenu: ReactNode) => (
    <div className="ed-bloc" data-bloc={b.id} data-choisi={b.id === choisi || undefined} role="group" tabIndex={0} aria-label={`${NOMS_BLOC[b.type]} block`}
      onClick={(e: MouseEvent) => { e.stopPropagation(); e.preventDefault(); prendre(b, e.target as Element); }}
      onKeyDown={(e: KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); prendre(b, null); } }}>
      {b.type === 'section' || b.type === 'columns' ? contenu : <div inert>{contenu}</div>}
    </div>
  ), [choisi, prendre]);

  // ── Gestes ────────────────────────────────────────────────────────────────────────────────────────────────
  const ajouter = (type: TypeBloc) => {
    const b = nouveauBloc(type);
    const cible = lieu && places(page).find((x) => x.place === lieu);
    const ou = cible && peutAller(type, cible.place) ? { place: cible.place, index: cible.blocs.length } : ouAjouter(page, choisi, type);
    changer((x) => inserer(x, ou.place, ou.index, b));
    setChoisi(b.id); setLieu(null); setOnglet('block');
    montrer(b.id);
  };
  const copierBloc = (id: string) => {
    const r = dupliquer(page, id);
    if (!r.id) return;
    changer(() => r.page); setChoisi(r.id); montrer(r.id);
  };

  // ── Glisser ───────────────────────────────────────────────────────────────────────────────────────────────
  const lacher = (tenu: Tenu, c: Cible) => {
    const neuf = 'type' in tenu ? nouveauBloc(tenu.type) : null;
    const id = neuf ? neuf.id : (tenu as { id: string }).id;
    changer((x) => (neuf ? inserer(x, c.place, c.index, neuf) : deposer(x, id, c.place, c.index)));
    setChoisi(id); setLieu(null); setOnglet('block');
    montrer(id);
  };
  const { saisir, enMain, ligne: trait, etiquette } = useGlisser({ scene, cadre, page, lacher });
  const saisirBloc = (e: PointerEvent) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-bloc]'), b = el && trouverBloc(page, el.dataset.bloc!);
    if (b) saisir(e, { id: b.id }, b.type, el);
  };

  // ── Aperçu de la vente : le serveur le rend, avec les textes en cours ─────────────────────────────────────
  const caisse = useMemo(() => { for (const t of ['checkout', 'offer'] as const) for (const { blocs } of places(page)) { const b = blocs.find((x) => x.type === t); if (b) return b; } return null; }, [page]);
  const textes = caisse?.type === 'checkout' ? caisse.button : caisse?.type === 'offer' ? `${caisse.yes}\u0000${caisse.no}` : null;
  const [vente, setVente] = useState<ReactNode>(p.vente);
  const textesRendus = useRef(textes);
  useEffect(() => {
    if (textes === null || textes === textesRendus.current) return;
    const t = setTimeout(async () => {
      try { const n = await apercuVente(p.etapeId, textes.split('\u0000')); textesRendus.current = textes; setVente(n); } catch { /* l'aperçu garde le texte d'avant */ }
    }, 600);
    return () => clearTimeout(t);
  }, [textes, p.etapeId]);

  const ctx: ContexteRendu = useMemo(() => ({
    etapeId: p.etapeId, apercu: true, suivante: p.suivante, etapes: Object.fromEntries(p.etapes.filter((e) => e.publiee).map((e) => [e.id, e.chemin])),
    variables: {}, champs: p.champs, prix: Object.fromEntries(p.prix.map((x) => [x.id, x])), maintenant: p.maintenant, debut: p.maintenant,
    echeance: p.delaiJours ? p.maintenant + p.delaiJours * 86400e3 : null,
    vente: (b) => (p.prixChoisi || b.type === 'receipt' ? vente : <div className="tp-vide">{b.type === 'checkout' ? 'The order form shows here once a price is chosen.' : 'The offer buttons show here once a price is chosen.'}</div>),
  }), [p, vente]);
  const outils: OutilsBloc = { etapes: p.etapes.filter((e) => e.id !== p.etapeId), parties: partiesDe(page), champs: p.champs, prix: p.prix, reglages: p.reglages, prixChoisi: p.prixChoisi, delai: !!p.delaiJours };

  const permis = (t: TypeBloc) => (t === 'checkout' ? p.genre === 'checkout' && !contient(page, t) : t === 'offer' ? (p.genre === 'upsell' || p.genre === 'downsell') && !contient(page, t) : t === 'receipt' ? p.genre === 'thankyou' && !contient(page, t) : true);
  const pos = bloc ? positionDe(page, bloc.id) : null;
  const ailleurs = bloc && pos ? places(page).filter((x) => x.place !== pos.place && x.place !== bloc.id && !x.place.startsWith(`${bloc.id}:`) && peutAller(bloc.type, x.place)) : [];
  const lieux = places(page);

  return (
    <div className="ed">
      <header className="ed-barre">
        <Retour href={p.retour.href}>{p.retour.nom}</Retour>
        <h1>{p.nom}{p.publiee ? null : <span className="badge orange">Not published</span>}</h1>
        <div className="ed-outils">
          <span className="fleches">
            <button type="button" disabled={!h.avant.length} onClick={() => { setMessage(null); setH(annuler); }} aria-label="Undo" title="Undo"><Tour /></button>
            <button type="button" disabled={!h.apres.length} onClick={() => { setMessage(null); setH(refaire); }} aria-label="Redo" title="Redo"><Tour refaire /></button>
          </span>
          <span className="ed-vue" role="group" aria-label="Preview size">
            <button type="button" aria-pressed={!telephone} onClick={() => setTelephone(false)}>Computer</button>
            <button type="button" aria-pressed={telephone} onClick={() => setTelephone(true)}>Phone</button>
          </span>
          <Link href={p.reglages} className="btn sm">Settings</Link>
          <a href={p.chemin} target="_blank" className="btn sm">View<Externe size={14} /></a>
          <button type="button" className="btn primaire sm" disabled={!modifiee || enregistre} onClick={() => void enregistrer()}>{enregistre ? 'Saving…' : 'Save'}</button>
        </div>
      </header>
      <div className="ed-etat" aria-live="polite">
        {message ? <span className={message.ok ? undefined : 'ed-erreur'}>{message.texte}</span> : <span>{modifiee ? ETATS[etat === 'jour' ? 'attente' : etat] : 'Saved'}</span>}
        {modifiee && !enregistre ? <button type="button" className="ed-lien" onClick={() => void abandonner()}>Discard draft</button> : null}
      </div>
      {retrouvee ? (
        <div className="message info ed-retrouvee" role="status">
          <span>Changes made on this device were not saved.</span>
          <button type="button" className="btn sm" onClick={() => { const r = retrouvee; setRetrouvee(null); changer(() => r); }}>Bring them back</button>
          <button type="button" className="btn discret sm" onClick={() => { setRetrouvee(null); if (enCours.current === dernier.current) local.oter(p.etapeId); }}>Discard</button>
        </div>
      ) : null}
      <div className="ed-corps">
        <div ref={scene} className="ed-scene" onPointerDown={saisirBloc} onClick={() => { setChoisi(null); setLieu(null); setOnglet('add'); }}>
          <div ref={cadre} className="ed-cadre" data-telephone={telephone || undefined}>
            {page.blocks.length ? <Rendu page={page} ctx={ctx} envelopper={envelopper} /> : <div className="ed-vierge" data-place="page"><b>This page is empty</b>Choose a first block in “Add”.</div>}
            {enMain ? <div ref={trait} className="ed-trait" hidden /> : null}
          </div>
        </div>
        <aside className="ed-panneau">
          <div className="onglets" role="tablist" aria-label="Page editor">
            {([['add', 'Add'], ['block', 'Block'], ['style', 'Style'], ['history', 'History']] as const).map(([id, nom]) => <button key={id} type="button" role="tab" aria-selected={onglet === id} onClick={() => setOnglet(id)}>{nom}</button>)}
          </div>
          <div className="ed-reglages">
            {onglet === 'add' ? (
              <>
                {lieux.length > 1 ? (
                  <label className="champ"><span>Add to</span>
                    <select className="select" value={lieu ?? ''} onChange={(e) => setLieu(e.target.value || null)}>
                      <option value="">{bloc ? `${bloc.type === 'section' || bloc.type === 'columns' ? 'Inside' : 'After'} the selected ${NOMS_BLOC[bloc.type].toLowerCase()}` : 'End of the page'}</option>
                      {lieux.map((x) => <option key={x.place} value={x.place}>{x.nom}</option>)}
                    </select>
                  </label>
                ) : null}
                <div className="ed-palette">{TYPES_BLOC.filter(permis).map((t) => <button key={t} type="button" onPointerDown={(e) => saisir(e, { type: t }, t, e.currentTarget)} onClick={() => ajouter(t)}><IconeBloc type={t} />{NOMS_BLOC[t]}</button>)}</div>
              </>
            ) : onglet === 'block' ? (
              bloc && pos ? (
                <>
                  <div className="ed-tete">
                    <b>{NOMS_BLOC[bloc.type]}</b>
                    <span className="ed-gestes">
                      <span className="fleches">
                        <button type="button" disabled={pos.index === 0} onClick={() => { changer((x) => deplacer(x, bloc.id, -1)); montrer(bloc.id); }} aria-label="Move block up">↑</button>
                        <button type="button" disabled={pos.index === pos.total - 1} onClick={() => { changer((x) => deplacer(x, bloc.id, 1)); montrer(bloc.id); }} aria-label="Move block down">↓</button>
                      </span>
                      {bloc.type === 'checkout' || bloc.type === 'offer' || bloc.type === 'receipt' ? null : <button type="button" className="btn discret sm" onClick={() => copierBloc(bloc.id)}>Duplicate</button>}
                      <button type="button" className="btn discret sm" onClick={() => { changer((x) => retirer(x, bloc.id)); setChoisi(null); setOnglet('add'); }}>Delete</button>
                    </span>
                  </div>
                  <ReglagesBloc key={bloc.id} b={bloc} outils={outils} maj={(c, cle) => changer((x) => modifier(x, bloc.id, c), cle ?? null)} />
                  {ailleurs.length ? (
                    <label className="champ"><span>Move to</span>
                      <select className="select" value="" onChange={(e) => { const v = e.target.value; if (v) { changer((x) => envoyer(x, bloc.id, v)); montrer(bloc.id); } }}>
                        <option value="">Choose a place</option>
                        {ailleurs.map((x) => <option key={x.place} value={x.place}>{x.nom}</option>)}
                      </select>
                    </label>
                  ) : null}
                </>
              ) : <div className="vide"><b>No block selected</b>Click a block on the page to change it.</div>
            ) : onglet === 'style' ? <ReglagesStyle s={page.style} maj={(c, cle) => changer((x) => ({ ...x, style: { ...x.style, ...c } }), cle ?? null)} />
              : <Historique etapeId={p.etapeId} version={enLigne} reprendre={(v) => { setChoisi(null); changer(() => v); setMessage({ ok: true, texte: 'Version restored. Save to put it online.' }); }} />}
          </div>
        </aside>
      </div>
      {enMain ? <div ref={etiquette} className="ed-etiquette" aria-hidden><IconeBloc type={enMain} size={15} />{NOMS_BLOC[enMain]}</div> : null}
    </div>
  );
}

const Tour = ({ refaire: r }: { refaire?: boolean }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={r ? { transform: 'scaleX(-1)' } : undefined}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
);

const DATE = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
function Historique({ etapeId, version, reprendre }: { etapeId: string; version: string; reprendre: (p: Page) => void }) {
  const [liste, setListe] = useState<Version[] | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let ici = true;
    listerVersions(etapeId).then((l) => { if (ici) setListe(l); }, () => { if (ici) setErreur('The versions could not be loaded. Try again.'); });
    return () => { ici = false; };
  }, [etapeId, version]);
  if (erreur) return <p className="message erreur" role="alert">{erreur}</p>;
  if (!liste) return <p className="ed-attente">Loading…</p>;
  if (!liste.length) return <div className="vide"><b>No earlier version</b>Each time you save, a version is kept here.</div>;
  return (
    <ul className="ed-versions">
      {liste.map((v, i) => (
        <li key={v.id}>
          <span><b>{DATE.format(new Date(v.saved_at))}</b>{v.par ? <small>{v.par}</small> : null}</span>
          {i === 0 ? <span className="badge">Current</span> : <button type="button" className="btn sm" onClick={async () => { setErreur(''); try { const p = await ouvrirVersion(etapeId, v.id); if (p) reprendre(p); else setErreur('This version no longer exists.'); } catch { setErreur('This version could not be opened. Try again.'); } }}>Restore</button>}
        </li>
      ))}
    </ul>
  );
}
