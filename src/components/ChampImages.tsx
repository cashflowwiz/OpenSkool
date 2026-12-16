'use client';
// Plusieurs images dans un formulaire de l'admin (page de vente) : ajouter par le bouton ou en glissant, retirer,
// avancer d'un rang. La liste part dans un champ caché, en JSON : les images déjà gardées par leur adresse, les
// nouvelles réduites en WebP (lues par lireChampImages, src/lib/images.ts).
import { useEffect, useRef, useState } from 'react';
import { versWebp } from '@/components/ChampImage';
import { Croix, Gauche } from '@/components/icones';

// Un envoi de formulaire est limité à 4,5 Mo : au-delà, on enregistre en deux fois.
const ENVOI_MAX = 4_000_000;

export default function ChampImages({ nom, label, valeurs, max }: { nom: string; label: string; valeurs: string[]; max: number }) {
  const [liste, setListe] = useState(valeurs);
  const [survol, setSurvol] = useState(false);
  const [erreur, setErreur] = useState('');
  const entree = useRef<HTMLInputElement>(null);
  const gardees = JSON.stringify(valeurs);
  // Après l'enregistrement, la page renvoie les adresses des images gardées.
  useEffect(() => { setListe(JSON.parse(gardees)); }, [gardees]);

  async function prendre(fichiers: FileList | null) {
    setErreur('');
    let suite = liste;
    for (const f of Array.from(fichiers ?? [])) {
      if (suite.length >= max) { setErreur(`${max} images at most.`); break; }
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { setErreur('Use JPEG, PNG or WebP images.'); continue; }
      let d: string;
      try { d = await versWebp(f, 1600); } catch { setErreur('This image can\'t be read.'); continue; }
      if ([...suite, d].filter((x) => x.startsWith('data:')).join('').length > ENVOI_MAX) { setErreur('Save these images first, then add the others.'); break; }
      suite = [...suite, d];
    }
    setListe(suite);
  }

  return (
    <div className="champ">
      <span>{label}</span>
      <div className={`champ-images${survol ? ' survol' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setSurvol(true); }} onDragLeave={() => setSurvol(false)}
        onDrop={(e) => { e.preventDefault(); setSurvol(false); prendre(e.dataTransfer.files); }}>
        {liste.map((x, i) => (
          <div key={`${i}${x.slice(-40)}`} className="champ-images-une">
            <img src={x} alt="" />
            {i > 0 ? <button type="button" className="avancer" aria-label="Move earlier" title="Move earlier" onClick={() => setListe(liste.map((y, n) => (n === i - 1 ? x : n === i ? liste[i - 1] : y)))}><Gauche size={14} /></button> : null}
            <button type="button" className="retirer" aria-label="Remove" title="Remove" onClick={() => setListe(liste.filter((_, n) => n !== i))}><Croix size={14} /></button>
          </div>
        ))}
        {liste.length < max ? <button type="button" className="champ-images-plus" onClick={() => entree.current?.click()}>Add images</button> : null}
      </div>
      {erreur ? <small role="alert">{erreur}</small> : null}
      <input ref={entree} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={async (e) => { const c = e.target; await prendre(c.files); c.value = ''; }} />
      <input type="hidden" name={nom} value={JSON.stringify(liste)} />
    </div>
  );
}
