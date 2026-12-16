'use client';
import { useActionState } from 'react';
import BoutonEnvoi from './BoutonEnvoi';
import { garderSaisie } from '@/components/garderSaisie';
import { commenter, type EtatCommentaire } from '@/app/actions';

export default function FormCommentaire({ lessonId, parentId, placeholder = 'A question or a thought?', compact = false }: { lessonId: string; parentId?: string; placeholder?: string; compact?: boolean }) {
  const [etat, agir] = useActionState(commenter, {} as EtatCommentaire);
  return (
    <form action={agir} onSubmit={garderSaisie(agir)} className="form-commentaire" key={etat.n ?? 0}>
      <input type="hidden" name="lesson" value={lessonId} />
      {parentId ? <input type="hidden" name="parent" value={parentId} /> : null}
      <label className="sr" htmlFor={`c-${parentId ?? lessonId}`}>Your comment</label>
      <textarea id={`c-${parentId ?? lessonId}`} name="body" className="textarea" placeholder={placeholder} maxLength={2000} required rows={compact ? 2 : 3} style={compact ? { minHeight: 64 } : undefined} />
      <div className="ligne">
        {etat.erreur ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{etat.erreur}</span> : <span />}
        <BoutonEnvoi className={`btn primaire${compact ? ' sm' : ''}`} enCours="Sending…">{parentId ? 'Reply' : 'Post'}</BoutonEnvoi>
      </div>
    </form>
  );
}
