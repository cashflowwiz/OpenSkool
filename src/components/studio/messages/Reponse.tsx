'use client';
// Répondre à un SMS, et marquer la conversation lue quand on l'ouvre.
import { useActionState, useEffect, useRef, useState } from 'react';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { reprendre } from '@/components/reprendre';
import { marquerFilLu, repondre } from '@/app/studio/sms/actions';
import { lisser, LONGUEUR_MAX, taille } from '@/lib/studio/sms/segments';

type Etat = { ok?: string; erreur?: string; n?: number };

export function MarquerLu({ contact, cle }: { contact: string; cle: string }) {
  useEffect(() => { void marquerFilLu(contact); }, [contact, cle]);
  return null;
}

export default function Reponse({ contact, cle, nom }: { contact: string; cle: string; nom: string }) {
  const [etat, agir] = useActionState(repondre, {} as Etat);
  const [corps, setCorps] = useState('');
  const form = useRef<HTMLFormElement>(null);
  // La même clé tant que ce message n'est pas parti : un double envoi ne part qu'une fois. `n` compte les messages partis.
  const [base] = useState(cle);
  const [vide, setVide] = useState(0);
  const n = etat.n ?? 0;
  if (n !== vide) { setVide(n); setCorps(''); }
  const t = taille(lisser(corps));
  return (
    <form action={agir} ref={form} className="dm-form">
      <input type="hidden" name="contact" value={contact} />
      <input type="hidden" name="cle" value={`${base}:${n}`} />
      <label className="sr" htmlFor="sms-reponse">Your message</label>
      <textarea ref={reprendre(corps, setCorps)} id="sms-reponse" name="corps" className="textarea" rows={1} maxLength={LONGUEUR_MAX} required placeholder={`Text ${nom}`} value={corps} onChange={(e) => setCorps(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); form.current?.requestSubmit(); } }} />
      <BoutonEnvoi className="btn primaire sm" enCours="Sending…">Send</BoutonEnvoi>
      {etat.erreur ? <span className="small dm-erreur" role="alert">{etat.erreur}</span> : t.segments > 1 ? <span className="small faint" style={{ flexBasis: '100%' }}>{t.segments} segments</span> : null}
    </form>
  );
}
