'use client';
// Allumer ou éteindre une étape, depuis la liste.
import { useActionState } from 'react';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { basculerEtape } from '@/app/studio/emails/actions';

export default function Interrupteur({ id, active }: { id: string; active: boolean }) {
  const [etat, agir] = useActionState(basculerEtape, {} as { erreur?: string });
  return (
    <form action={agir} className="seq-allumer">
      <input type="hidden" name="id" value={id} />
      <BoutonEnvoi className="btn sm">{active ? 'Turn off' : 'Turn on'}</BoutonEnvoi>
      {etat.erreur ? <small role="alert">{etat.erreur}</small> : null}
    </form>
  );
}
