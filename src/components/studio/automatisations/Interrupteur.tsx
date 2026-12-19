'use client';
// Allumer ou éteindre une automatisation depuis la liste ou son en-tête. Un refus (il reste quelque chose à corriger)
// s'écrit sous le bouton, avec le lien vers le fil.
import { useActionState } from 'react';
import Link from 'next/link';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { basculer } from '@/app/studio/automatisations/actions';

export default function Interrupteur({ id, active, nom, className = 'btn sm' }: { id: string; active: boolean; nom: string; className?: string }) {
  const [etat, agir] = useActionState(basculer, {});
  return (
    <form action={agir} className="auto-interrupteur">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? '0' : '1'} />
      <BoutonEnvoi className={className} aria-label={`${active ? 'Turn off' : 'Turn on'} ${nom}`}>{active ? 'Turn off' : 'Turn on'}</BoutonEnvoi>
      {etat.erreur ? <span className="auto-refus" role="alert">{etat.erreur} <Link className="lien" href={`/studio/automatisations/${id}`}>Open</Link></span> : null}
    </form>
  );
}
