'use client';
// Le bon de commande, côté navigateur : les choix, le récapitulatif qui suit chaque changement, l'envoi. Le calcul est
// celui du serveur (calcul.ts), qui le refait avec les prix relus en base avant tout paiement.
// Une erreur n'efface rien ; ce qui est écrit est aussi gardé pour un retour depuis la page de paiement (sessionStorage).
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { appliquerCoupon, commander } from '@/app/paiement/actions';
import { montant } from '@/lib/studio/argent';
import { calculer, phraseAccord, phrasePrix, phraseSuite, texteBouton, type CouponVente, type PrixVente } from '@/lib/studio/ventes/calcul';
import { PAYS } from '@/lib/studio/tunnels/pays';
import { reprendre, reprendreCoche } from '@/components/reprendre';
import ChampCarteEssai, { CARTE_VIDE, scenario } from './ChampCarteEssai';

export interface PrixAffiche extends PrixVente { role: 'main' | 'bump'; titre: string | null; texte: string | null; image_url: string | null; physique: boolean; epuise: boolean }

const VIDE = { prenom: '', nom: '', email: '', line1: '', line2: '', city: '', zip: '', state: '', country: '' };
type Saisie = typeof VIDE;

export default function FormCommande({ etapeId, cle: cleServeur, prix, acheteur, bouton, maintenant, fuseau, offresSuivantes, livraisonSuivante, essai, apercu }: {
  etapeId: string; cle: string; prix: PrixAffiche[]; acheteur: { prenom: string; nom: string; email: string }; bouton?: string; maintenant: string; fuseau: string;
  /** Une offre en un clic suit ce bon de commande : la carte est gardée, et l'accord le dit. */
  offresSuivantes: boolean; livraisonSuivante: boolean; essai: boolean; apercu: boolean;
}) {
  const router = useRouter();
  // La clé du premier affichage reste celle du formulaire : un second envoi retombe sur la même commande.
  const [cle] = useState(cleServeur);
  const principaux = prix.filter((p) => p.role === 'main'), ajouts = prix.filter((p) => p.role === 'bump' && !p.epuise);
  const [choisi, setChoisi] = useState(() => (principaux.find((p) => !p.epuise) ?? principaux[0]).id);
  const [pris, setPris] = useState<string[]>([]);
  const [saisie, setSaisie] = useState<Saisie>({ ...VIDE, ...acheteur });
  const [carte, setCarte] = useState(CARTE_VIDE);
  const [code, setCode] = useState(''), [codeOuvert, setCodeOuvert] = useState(false);
  const [coupon, setCoupon] = useState<CouponVente | null>(null);
  const [erreur, setErreur] = useState<{ texte: string; champ?: string } | null>(null);
  const [pret, setPret] = useState(false), [part, setPart] = useState(false);
  const [attend, demarrer] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const memoire = `commande:${etapeId}`;

  useEffect(() => {
    setPret(true);
    if (apercu) return;
    try {
      const m = JSON.parse(sessionStorage.getItem(memoire) ?? 'null') as { saisie?: Partial<Saisie>; choisi?: string; pris?: string[] } | null;
      // Ce que le visiteur vient de taper ou de choisir passe avant ce qui était gardé.
      const intact = (s: Saisie, k: string) => k in VIDE && s[k as keyof Saisie] === saisie[k as keyof Saisie];
      if (m?.saisie) setSaisie((s) => ({ ...s, ...Object.fromEntries(Object.entries(m.saisie!).filter(([k, v]) => intact(s, k) && typeof v === 'string' && v)) }));
      if (m?.choisi && prix.some((p) => p.id === m.choisi && p.role === 'main' && !p.epuise)) setChoisi((c) => (c === choisi ? m.choisi! : c));
    } catch { /* rien de gardé */ }
    // Revenu par le bouton « Précédent » du navigateur : la page reprend vie avec son bouton actif.
    const revenir = (e: PageTransitionEvent) => { if (e.persisted) setPart(false); };
    window.addEventListener('pageshow', revenir);
    return () => window.removeEventListener('pageshow', revenir);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pret || apercu) return;
    try { sessionStorage.setItem(memoire, JSON.stringify({ saisie, choisi })); } catch { /* stockage fermé */ }
  }, [saisie, choisi, pret, apercu, memoire]);

  const principal = principaux.find((p) => p.id === choisi) ?? principaux[0];
  const lignes = [principal, ...ajouts.filter((p) => pris.includes(p.id))];
  const calcul = useMemo(() => calculer(lignes.map((p) => ({ prix: p, role: p.role })), coupon, new Date(maintenant)), [choisi, pris, coupon, maintenant, prix]); // eslint-disable-line react-hooks/exhaustive-deps
  const livraison = livraisonSuivante || lignes.some((p) => p.physique);
  const accord = phraseAccord(calcul, { offresSuivantes, fuseau });
  const occupe = attend || part;

  const noter = (nom: keyof Saisie) => (v: string) => setSaisie((s) => ({ ...s, [nom]: v }));
  const ajouter = (id: string) => (oui: boolean) => setPris((l) => (oui ? [...l, id] : l.filter((x) => x !== id)));
  const champ = (nom: keyof Saisie, label: string, auto: string, o: { type?: string; large?: boolean; facultatif?: boolean } = {}) => (
    <label className={`ve-champ${o.large ? ' large' : ''}`} data-faux={erreur?.champ === nom ? '' : undefined}>
      <span>{label}{o.facultatif ? <em>Optional</em> : null}</span>
      <input ref={reprendre(saisie[nom], noter(nom))} name={nom} type={o.type ?? 'text'} autoComplete={auto} required={!o.facultatif} maxLength={200} value={saisie[nom]} aria-invalid={erreur?.champ === nom || undefined}
        onChange={(e) => { noter(nom)(e.target.value); if (erreur?.champ === nom) setErreur(null); }} />
    </label>
  );

  function appliquer() {
    if (!code.trim()) return;
    demarrer(async () => {
      const r = await appliquerCoupon(etapeId, choisi, pris, code);
      if ('erreur' in r) { setCoupon(null); setErreur({ texte: r.erreur, champ: 'code' }); } else { setCoupon(r.coupon); setErreur(null); }
    });
  }

  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (apercu || occupe) return;
    const cas = essai && calcul.carte ? scenario(carte) : null;
    if (essai && calcul.carte && !cas) { setErreur({ texte: 'Enter a card number, an expiry date and a CVC.', champ: 'carte' }); return; }
    setErreur(null);
    demarrer(async () => {
      const { prenom, nom, email, ...adresse } = saisie;
      const r = await commander({ etape: etapeId, cle, prix: choisi, bumps: lignes.slice(1).map((p) => p.id), code: coupon?.code ?? null, total: calcul.total_cents, email, prenom, nom, adresse: livraison ? adresse : null, carte: cas })
        .catch(() => ({ erreur: 'The connection was lost. Try again: you won’t be charged twice.' }) as Awaited<ReturnType<typeof commander>>);
      if ('url' in r) { setPart(true); window.location.assign(r.url); return; }
      setErreur({ texte: r.erreur, champ: r.champ });
      if (r.champ === 'code') { setCoupon(null); setCodeOuvert(true); }
      if (r.recharger) router.refresh();
      const faux = r.champ ? form.current?.querySelector<HTMLElement>(`[name="${r.champ}"]`) : null;
      faux?.focus();
    });
  }

  return (
    <form className="ve-cadre" ref={form} onSubmit={envoyer} method="post" noValidate={apercu}>
      <div className="ve-partie" style={{ gap: 26 }}>
        {principaux.length > 1 ? (
          <fieldset className="ve-choix">
            <legend className="ve-partie"><h3>Choose your plan</h3></legend>
            {principaux.map((p) => (
              <label key={p.id} className="ve-option">
                <input ref={reprendreCoche(p.id === choisi, () => setChoisi(p.id))} type="radio" name="prix" checked={p.id === choisi} disabled={p.epuise} onChange={() => setChoisi(p.id)} />
                <b>{p.titre || (p.label && p.label !== p.offre ? p.label : p.offre)}</b>
                <span className="ve-montant">{p.epuise ? 'Sold out' : p.type === 'one_time' ? phrasePrix(p) : ''}</span>
                {p.type !== 'one_time' ? <p>{phrasePrix(p)}</p> : null}{p.texte ? <p>{p.texte}</p> : null}
              </label>
            ))}
          </fieldset>
        ) : null}

        <div className="ve-partie">
          <h3>Your details</h3>
          <div className="ve-champs">
            {champ('prenom', 'First name', 'given-name')}
            {champ('nom', 'Last name', 'family-name', { facultatif: !livraison })}
            {champ('email', 'Email', 'email', { type: 'email', large: true })}
          </div>
        </div>

        {livraison ? (
          <div className="ve-partie">
            <h3>Shipping address</h3>
            <div className="ve-champs">
              {champ('line1', 'Address', 'address-line1', { large: true })}
              {champ('line2', 'Apartment, suite', 'address-line2', { large: true, facultatif: true })}
              {champ('city', 'City', 'address-level2')}
              {champ('zip', 'Postal code', 'postal-code')}
              {champ('state', 'State or region', 'address-level1', { facultatif: true })}
              <label className="ve-champ" data-faux={erreur?.champ === 'country' ? '' : undefined}><span>Country</span>
                <select ref={reprendre(saisie.country, noter('country'))} name="country" autoComplete="country" required value={saisie.country} onChange={(e) => noter('country')(e.target.value)}>
                  <option value="">Choose</option>{PAYS.map((p) => <option key={p.code} value={p.code}>{p.nom}</option>)}
                </select></label>
            </div>
          </div>
        ) : null}

        {ajouts.length > 0 ? (
          <div className="ve-choix">
            {ajouts.map((p) => (
              <label key={p.id} className="ve-option ve-ajout">
                <input ref={reprendreCoche(pris.includes(p.id), ajouter(p.id))} type="checkbox" checked={pris.includes(p.id)} onChange={(e) => ajouter(p.id)(e.target.checked)} />
                <b>{p.titre || `Add ${p.offre}`}</b>
                <span className="ve-montant">{p.type === 'one_time' ? `+${phrasePrix(p)}` : ''}</span>
                {p.texte || p.type !== 'one_time' ? <p>{[p.type !== 'one_time' ? phrasePrix(p) : '', p.texte ?? ''].filter(Boolean).join('. ')}</p> : null}
                {p.image_url ? <img src={p.image_url} alt="" /> : null}
              </label>
            ))}
          </div>
        ) : null}
      </div>

      <div className="ve-partie ve-payer" style={{ gap: 18 }}>
        <h3>Your order</h3>
        <div className="ve-recap" aria-live="polite">
          {calcul.lignes.map((l) => (
            <div key={l.prix.id}><span>{l.titre}{l.frais_cents > 0 ? <span className="ve-detail"> {l.suite?.trial ? 'setup fee' : `with ${montant(l.frais_cents, calcul.devise)} setup fee`}</span> : l.suite?.trial ? <span className="ve-detail"> free trial</span> : null}</span><span>{montant(l.brut_cents, calcul.devise)}</span></div>
          ))}
          {calcul.remise_cents > 0 ? <div className="ve-detail"><span>Discount {coupon?.code}</span><span>-{montant(calcul.remise_cents, calcul.devise)}</span></div> : null}
          <div className="ve-total"><span>Today</span><span>{montant(calcul.total_cents, calcul.devise)}</span></div>
          {calcul.lignes.some((l) => l.suite) ? (
            <div className="ve-ensuite" style={{ display: 'grid' }}>{calcul.lignes.filter((l) => l.suite).map((l) => <span key={l.prix.id} style={{ whiteSpace: 'normal' }}>{calcul.lignes.length > 1 ? `${l.titre}: ` : 'Then '}{phraseSuite(l.suite!, calcul.devise, fuseau)}</span>)}</div>
          ) : null}
        </div>

        {coupon ? <button type="button" className="ve-lien" onClick={() => { setCoupon(null); setCode(''); setCodeOuvert(false); }}>Remove code {coupon.code}</button>
          : codeOuvert ? (
            <div className="ve-code">
              <label className="ve-champ" data-faux={erreur?.champ === 'code' ? '' : undefined}><span>Discount code</span>
                <input name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!apercu) appliquer(); } }} /></label>
              <button type="button" className="ve-btn doux" disabled={occupe || apercu || !code.trim()} onClick={appliquer}>Apply</button>
            </div>
          ) : <button type="button" className="ve-lien" onClick={() => setCodeOuvert(true)}>Add a discount code</button>}

        {essai && calcul.carte ? <ChampCarteEssai valeur={carte} changer={(c) => { setCarte(c); if (erreur?.champ === 'carte') setErreur(null); }} erreur={erreur?.champ === 'carte' ? erreur.texte : undefined} /> : null}
        {erreur ? <p className="ve-erreur" role="alert">{erreur.texte}</p> : null}
        {accord ? <p className="ve-accord">{accord}</p> : null}
        <button type="submit" className="ve-btn plein" disabled={occupe || (!pret && !apercu) || principal.epuise}>{occupe ? 'One moment…' : bouton || texteBouton(calcul)}</button>
      </div>
    </form>
  );
}
