'use client';
// L'écriture d'un SMS : le texte, sa taille en segments (ce qui est facturé), et la bulle telle qu'elle arrive, avec la
// ligne de désinscription.
import { useRef, useState } from 'react';
import { avecMention, lisser, LONGUEUR_MAX, taille } from '@/lib/studio/sms/segments';
import { remplacer, valeursExemple } from '@/lib/studio/messages/variables';
import { reprendre } from '@/components/reprendre';
import Variables, { type Variable } from './Variables';
import { inserer } from './inserer';

export interface MentionSms { langue: 'en' | 'fr'; lien: string | null }

export default function RedactionSms({ body, champs, mention }: { body: string; champs: Variable[]; mention: MentionSms }) {
  const [corps, setCorps] = useState(body);
  const ref = useRef<HTMLTextAreaElement>(null);
  const recu = corps.trim() ? avecMention(lisser(remplacer(corps, valeursExemple(champs))), mention.langue, mention.lien) : '';
  const t = taille(recu);
  return (
    <div className="sms-ecrire">
      <div className="champ">
        <div className="redac-tete"><span className="redac-label" id="sms-message">Message</span><Variables champs={champs} choisir={(x) => inserer(ref.current!, x)} /></div>
        <textarea ref={(e) => { ref.current = e; reprendre(corps, setCorps)(e); }} className="textarea sms-corps" name="body_md" maxLength={LONGUEUR_MAX} aria-labelledby="sms-message" value={corps} onChange={(e) => setCorps(e.target.value)} />
        <small aria-live="polite" className="tnum">
          {t.caracteres} {t.caracteres === 1 ? 'character' : 'characters'}, {t.segments} {t.segments === 1 ? 'segment' : 'segments'}{t.encodage === 'UCS-2' ? `. Special characters: ${t.segments > 1 ? 67 : 70} per segment instead of ${t.segments > 1 ? 153 : 160}` : ''}
        </small>
      </div>
      <div className="champ"><span>What they receive</span><div className="sms-telephone">{recu ? <p className="sms-bulle">{recu}</p> : <p className="small faint">Your message appears here.</p>}</div></div>
    </div>
  );
}
