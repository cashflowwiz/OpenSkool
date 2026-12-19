'use client';
// Les deux réponses à une offre en un clic. Les boutons se ferment dès le premier clic et jusqu'à la page suivante ; le
// serveur, lui, ne débite de toute façon qu'une fois.
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { accepter, refuser, type Reponse } from '@/app/paiement/actions';
import { reprendreCoche } from '@/components/reprendre';

export interface Choix { id: string; offre: string; titre: string; prix: string; texte: string | null; description: string; aujourdhui_cents: number; suite: string; accord: string }

export default function FormOffre({ etapeId, choix, oui, non, apercu }: { etapeId: string; choix: Choix[]; oui: string; non: string; apercu: boolean }) {
  const router = useRouter();
  const [choisi, setChoisi] = useState(choix[0].id);
  const [erreur, setErreur] = useState<{ texte: string; carte?: boolean } | null>(null);
  const [part, setPart] = useState<'oui' | 'non' | null>(null);
  const [attend, demarrer] = useTransition();
  useEffect(() => {
    const revenir = (e: PageTransitionEvent) => { if (e.persisted) setPart(null); };
    window.addEventListener('pageshow', revenir);
    return () => window.removeEventListener('pageshow', revenir);
  }, []);
  const c = choix.find((x) => x.id === choisi) ?? choix[0];
  const occupe = attend || part !== null;

  function repondre(reponse: 'oui' | 'non', fn: () => Promise<Reponse>) {
    if (apercu || occupe) return;
    setErreur(null); setPart(reponse);
    demarrer(async () => {
      const r = await fn().catch(() => ({ erreur: 'The connection was lost. Try again: you won’t be charged twice.' }) as Reponse);
      if ('url' in r) { window.location.assign(r.url); return; }
      setPart(null); setErreur({ texte: r.erreur, carte: r.carte });
      if (r.recharger) router.refresh();
    });
  }

  return (
    <div className="ve-offre">
      {choix.length > 1 ? (
        <fieldset className="ve-choix">
          {choix.map((x) => (
            <label key={x.id} className="ve-option"><input ref={reprendreCoche(x.id === choisi, () => setChoisi(x.id))} type="radio" name={`offre-${etapeId}`} checked={x.id === choisi} onChange={() => setChoisi(x.id)} /><b>{x.titre}</b><span />
              <p>{x.prix}{x.texte ? `. ${x.texte}` : ''}</p></label>
          ))}
        </fieldset>
      ) : <div className="ve-offre-tete"><b>{c.offre}</b>{c.description ? <p>{c.description}</p> : null}<p className="ve-prix">{c.prix}</p></div>}
      {erreur ? <p className="ve-erreur" role="alert">{erreur.texte}</p> : null}
      <button type="button" className="ve-btn plein" disabled={occupe} onClick={() => repondre('oui', () => accepter(etapeId, c.id, c.aujourdhui_cents, erreur?.carte === true))}>{part === 'oui' ? 'One moment…' : erreur?.carte ? 'Pay with another card' : oui}</button>
      <p className="ve-accord">{c.suite}{c.accord ? ` ${c.accord}` : ''}</p>
      <button type="button" className="ve-lien" disabled={occupe} onClick={() => repondre('non', () => refuser(etapeId))}>{non}</button>
    </div>
  );
}

/** L'offre n'est plus à prendre (déjà acceptée, épuisée) : la suite du parcours. */
export function BoutonSuite({ etapeId, label = 'Continue' }: { etapeId: string; label?: string }) {
  const [erreur, setErreur] = useState('');
  const [attend, demarrer] = useTransition();
  return (
    <>
      <button type="button" className="ve-btn" disabled={attend} onClick={() => demarrer(async () => { const r = await refuser(etapeId); if ('url' in r) window.location.assign(r.url); else setErreur(r.erreur); })}>{attend ? 'One moment…' : label}</button>
      {erreur ? <p className="ve-erreur" role="alert">{erreur}</p> : null}
    </>
  );
}
