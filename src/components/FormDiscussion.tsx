'use client';
// Poser une question dans la Communauté, ou y répondre.
import { useActionState } from 'react';
import BoutonEnvoi from './BoutonEnvoi';
import { garderSaisie } from '@/components/garderSaisie';
import { repondre, type EtatCommunaute } from '@/app/(membre)/communaute/actions';

export function FormReponse({ discussionId }: { discussionId: string }) {
  const [etat, agir] = useActionState(repondre, {} as EtatCommunaute);
  return (
    <form action={agir} onSubmit={garderSaisie(agir)} className="form-commentaire" key={etat.n ?? 0}>
      <input type="hidden" name="discussion" value={discussionId} />
      <label className="sr" htmlFor="r-corps">Your comment</label>
      <textarea id="r-corps" name="corps" className="textarea" placeholder="Your comment" maxLength={3000} required rows={2} />
      <div className="ligne">
        {etat.erreur ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{etat.erreur}</span> : <span />}
        <BoutonEnvoi className="btn primaire sm" enCours="Sending…">Comment</BoutonEnvoi>
      </div>
    </form>
  );
}
