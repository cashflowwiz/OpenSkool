'use client';
// L'écriture d'un e-mail : objet, texte d'aperçu, message en Markdown avec ses boutons, et l'aperçu rendu par la même
// fonction que l'envoi.
import { useRef, useState, useTransition, type KeyboardEvent } from 'react';
import { apercuEmail } from '@/app/studio/emails/actions';
import { reprendre } from '@/components/reprendre';
import Cadre from './Cadre';
import Variables, { type Variable } from './Variables';
import { inserer, type ChampTexte } from './inserer';

type Ajouter = 'link' | 'button' | 'image';
const AJOUTS: Record<Ajouter, { titre: string; texte: string; adresse: string }> = {
  link: { titre: 'Link', texte: 'Text', adresse: 'Address' }, button: { titre: 'Button', texte: 'Text on the button', adresse: 'Address' }, image: { titre: 'Image', texte: 'Description', adresse: 'Image address' },
};

export default function Redaction({ subject, preview, body, champs }: { subject: string; preview: string; body: string; champs: Variable[] }) {
  const [v, setV] = useState({ subject, preview, body });
  const ecrire = (x: Partial<typeof v>) => setV((s) => ({ ...s, ...x }));
  const [vue, setVue] = useState<'write' | 'light' | 'dark'>('write');
  const [rendu, setRendu] = useState<{ subject: string; html: string } | null>(null);
  const [enCours, commencer] = useTransition();
  const [ajout, setAjout] = useState<Ajouter | null>(null);
  const [lien, setLien] = useState({ texte: '', adresse: '' });
  const corps = useRef<HTMLTextAreaElement>(null);
  // Le menu des variables écrit dans le dernier champ où se trouvait le curseur.
  const dernier = useRef<ChampTexte | null>(null);
  const noter = (e: { currentTarget: ChampTexte }) => { dernier.current = e.currentTarget; };

  const voir = (theme: 'light' | 'dark') => {
    setVue(theme);
    commencer(async () => { setRendu(await apercuEmail({ subject: v.subject, preview: v.preview, body_md: v.body, theme })); });
  };

  const entourer = (signe: string, defaut: string) => {
    const t = corps.current!;
    const choisi = t.value.slice(t.selectionStart, t.selectionEnd) || defaut;
    inserer(t, `${signe}${choisi}${signe}`, [signe.length, signe.length + choisi.length]);
  };
  // Un signe en tête de chaque ligne choisie.
  const enTete = (signe: string, defaut: string) => {
    const t = corps.current!;
    const debut = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1;
    const suite = t.value.indexOf('\n', t.selectionEnd), fin = suite < 0 ? t.value.length : suite;
    const lignes = t.value.slice(debut, fin) || defaut;
    t.setSelectionRange(debut, fin);
    inserer(t, lignes.split('\n').map((l) => (l.startsWith(signe) ? l.slice(signe.length) : signe + l)).join('\n'));
  };
  const ouvrir = (a: Ajouter) => {
    const t = corps.current!;
    setLien({ texte: t.value.slice(t.selectionStart, t.selectionEnd), adresse: '' });
    setAjout(ajout === a ? null : a);
  };
  const poser = () => {
    const t = corps.current!, brut = lien.adresse.trim();
    if (!brut || !ajout) return;
    const adresse = (/^([a-z][a-z0-9+.-]*:|\/|\{\{)/i.test(brut) ? brut : brut.includes('@') ? `mailto:${brut}` : `https://${brut}`).replace(/[()\s]/g, (c) => encodeURIComponent(c).replace('(', '%28').replace(')', '%29'));
    const texte = (lien.texte.trim() || (ajout === 'image' ? '' : brut)).replace(/[[\]]/g, '\\$&');
    const avant = t.value.slice(0, t.selectionStart), apres = t.value.slice(t.selectionEnd);
    // Un bouton ou une image tient seul dans son paragraphe.
    const seul = (s: string) => `${!avant || avant.endsWith('\n\n') ? '' : avant.endsWith('\n') ? '\n' : '\n\n'}${s}${apres.startsWith('\n\n') ? '' : apres.startsWith('\n') ? '\n' : '\n\n'}`;
    inserer(t, ajout === 'link' ? `[${texte}](${adresse})` : ajout === 'button' ? seul(`[${texte}](${adresse} "button")`) : seul(`![${texte}](${adresse})`));
    setAjout(null);
  };
  const entree = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); poser(); } if (e.key === 'Escape') setAjout(null); };
  const raccourcis = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (e.key === 'b') { e.preventDefault(); entourer('**', 'bold text'); }
    if (e.key === 'i') { e.preventDefault(); entourer('*', 'italic text'); }
    if (e.key === 'k') { e.preventDefault(); ouvrir('link'); }
  };
  const ecrit = vue === 'write';

  return (
    <div className="form">
      <label className="champ"><span>Subject</span><input ref={reprendre(v.subject, (subject) => ecrire({ subject }))} className="input" name="subject" maxLength={300} value={v.subject} onFocus={noter} onChange={(e) => ecrire({ subject: e.target.value })} /></label>
      <label className="champ"><span>Preview text <em>(optional)</em></span><input ref={reprendre(v.preview, (preview) => ecrire({ preview }))} className="input" name="preview" maxLength={300} value={v.preview} onFocus={noter} onChange={(e) => ecrire({ preview: e.target.value })} /><small>Shown next to the subject in the inbox.</small></label>
      <div className="champ">
        <div className="redac-tete">
          <span className="redac-label" id="redac-message">Message</span>
          <div className="choix" role="tablist" aria-label="View">
            <button type="button" role="tab" aria-selected={ecrit} onClick={() => setVue('write')}>Write</button>
            <button type="button" role="tab" aria-selected={vue === 'light'} onClick={() => voir('light')}>Preview</button>
            <button type="button" role="tab" aria-selected={vue === 'dark'} onClick={() => voir('dark')}>Dark preview</button>
          </div>
        </div>
        <div className="redac" hidden={!ecrit}>
          <div className="redac-outils" role="toolbar" aria-label="Formatting">
            <button type="button" onClick={() => entourer('**', 'bold text')}><b>Bold</b></button>
            <button type="button" onClick={() => entourer('*', 'italic text')}><i>Italic</i></button>
            <button type="button" onClick={() => enTete('## ', 'Heading')}>Heading</button>
            <button type="button" onClick={() => enTete('- ', 'First item')}>List</button>
            <button type="button" onClick={() => enTete('> ', 'Quote')}>Quote</button>
            <button type="button" aria-expanded={ajout === 'link'} onClick={() => ouvrir('link')}>Link</button>
            <button type="button" aria-expanded={ajout === 'button'} onClick={() => ouvrir('button')}>Button</button>
            <button type="button" aria-expanded={ajout === 'image'} onClick={() => ouvrir('image')}>Image</button>
            <Variables champs={champs} choisir={(x) => inserer(dernier.current ?? corps.current!, x)} />
          </div>
          {ajout ? (
            <div className="redac-ajout" onChange={(e) => e.stopPropagation()}>
              <input className="input" aria-label={AJOUTS[ajout].texte} placeholder={AJOUTS[ajout].texte} value={lien.texte} autoFocus={!lien.texte} onKeyDown={entree} onChange={(e) => setLien({ ...lien, texte: e.target.value })} />
              <input className="input" aria-label={AJOUTS[ajout].adresse} placeholder="https://example.com" inputMode="url" value={lien.adresse} autoFocus={Boolean(lien.texte)} onKeyDown={entree} onChange={(e) => setLien({ ...lien, adresse: e.target.value })} />
              <button type="button" className="btn sm" disabled={!lien.adresse.trim()} onClick={poser}>Insert {AJOUTS[ajout].titre.toLowerCase()}</button>
              <button type="button" className="btn discret sm" onClick={() => setAjout(null)}>Cancel</button>
            </div>
          ) : null}
          <textarea ref={(e) => { corps.current = e; reprendre(v.body, (body) => ecrire({ body }))(e); }} className="textarea redac-corps" name="body_md" maxLength={100000} aria-labelledby="redac-message" value={v.body} onFocus={noter} onKeyDown={raccourcis} onChange={(e) => ecrire({ body: e.target.value })} />
        </div>
        {ecrit ? null : (
          <div className={`apercu${enCours ? ' attend' : ''}`} data-vue={vue}>
            <p className="apercu-objet"><b>{rendu?.subject || 'No subject'}</b></p>
            {rendu ? <Cadre html={rendu.html} titre="Email preview" /> : null}
          </div>
        )}
      </div>
    </div>
  );
}
