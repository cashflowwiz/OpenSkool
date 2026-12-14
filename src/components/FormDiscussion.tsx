'use client';
// Poser une question dans la Communauté, ou y répondre.
import { useActionState } from 'react';
import BoutonEnvoi from './BoutonEnvoi';
import { repondre, type EtatCommunaute } from '@/app/(membre)/communaute/actions';

export function FormReponse({ discussionId }: { discussionId: string }) {
  const [etat, agir] = useActionState(repondre, {} as EtatCommunaute);
  return (
    <form action={agir} className="form-commentaire" key={etat.n ?? 0}>
      <input type="hidden" name="discussion" value={discussionId} />
      <label className="sr" htmlFor="r-corps">Votre commentaire</label>
      <textarea id="r-corps" name="corps" className="textarea" placeholder="Votre commentaire" maxLength={3000} required rows={2} />
      <div className="ligne">
        {etat.erreur ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{etat.erreur}</span> : <span />}
        <BoutonEnvoi className="btn primaire sm" enCours="Envoi…">Commenter</BoutonEnvoi>
      </div>
    </form>
  );
}
