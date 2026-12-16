'use client';
// Le fil d'une conversation privée : il descend au dernier message, se relit seul toutes les 8 secondes tant que la
// page est visible, et le champ se vide après l'envoi. Entrée envoie, Maj+Entrée va à la ligne.
import { useActionState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { garderSaisie } from '@/components/garderSaisie';
import BoutonEnvoi from './BoutonEnvoi';
import { envoyerMessage, type EtatMessage } from '@/app/(membre)/messages/actions';

export function Relecture({ secondes = 8 }: { secondes?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, secondes * 1000);
    return () => clearInterval(t);
  }, [router, secondes]);
  return null;
}

export function FinDuFil({ cle }: { cle: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'end' }); }, [cle]);
  return <div ref={ref} />;
}

export function FormMessage({ a, prenom }: { a: string; prenom: string }) {
  const [etat, agir] = useActionState(envoyerMessage, {} as EtatMessage);
  const form = useRef<HTMLFormElement>(null);
  return (
    <form action={agir} onSubmit={garderSaisie(agir)} ref={form} className="dm-form" key={etat.n ?? 0}>
      <input type="hidden" name="a" value={a} />
      <label className="sr" htmlFor="dm-corps">Your message</label>
      <textarea id="dm-corps" name="corps" className="textarea" rows={1} maxLength={3000} required autoFocus
        placeholder={`Message ${prenom}`}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); form.current?.requestSubmit(); } }} />
      <BoutonEnvoi className="btn primaire sm" enCours="Sending…">Send</BoutonEnvoi>
      {etat.erreur ? <span className="small dm-erreur" role="alert">{etat.erreur}</span> : null}
    </form>
  );
}
