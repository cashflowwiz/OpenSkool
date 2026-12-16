'use client';
// Un champ d'image de l'admin (couverture d'une formation, fond d'un encart) : l'aperçu au format de la carte,
// « Changer l'image » ou un glisser-déposer, et « Retirer ». L'image est réduite en WebP (1920 px au plus) dans
// le navigateur, puis envoyée avec le formulaire dans le champ caché <nom>_fichier (lu par src/lib/images.ts).
import { useEffect, useRef, useState } from 'react';

export async function versWebp(f: File, cote = 1920): Promise<string> {
  const img = await createImageBitmap(f);
  const k = Math.min(1, cote / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.84);
}

export default function ChampImage({ nom, label, valeur }: { nom: string; label: string; valeur: string | null }) {
  const [url, setUrl] = useState(valeur ?? '');
  const [donnee, setDonnee] = useState('');
  const [survol, setSurvol] = useState(false);
  const [erreur, setErreur] = useState('');
  const entree = useRef<HTMLInputElement>(null);
  // Après l'enregistrement, la page renvoie la nouvelle adresse : l'image envoyée n'est plus à renvoyer.
  useEffect(() => { setUrl(valeur ?? ''); setDonnee(''); }, [valeur]);
  const apercu = donnee || url;

  async function prendre(f: File | undefined | null) {
    setErreur('');
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { setErreur('Use a JPEG, PNG or WebP image.'); return; }
    try { setDonnee(await versWebp(f)); } catch { setErreur('This image can\'t be read.'); }
  }

  return (
    <div className="champ">
      <span>{label}</span>
      <div
        className={`champ-image${survol ? ' survol' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => { e.preventDefault(); setSurvol(false); prendre(e.dataTransfer.files?.[0]); }}
      >
        {apercu ? <img src={apercu} alt="" /> : <button type="button" className="champ-image-vide" onClick={() => entree.current?.click()}>Drop an image here</button>}
      </div>
      <div className="ligne" style={{ gap: 8, marginTop: 8 }}>
        <button type="button" className="btn sm" onClick={() => entree.current?.click()}>{apercu ? 'Change image' : 'Add an image'}</button>
        {apercu ? <button type="button" className="btn discret sm" onClick={() => { setUrl(''); setDonnee(''); }}>Remove</button> : null}
      </div>
      {erreur ? <small>{erreur}</small> : null}
      <input ref={entree} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { prendre(e.target.files?.[0]); e.target.value = ''; }} />
      <input type="hidden" name={nom} value={url} />
      <input type="hidden" name={`${nom}_fichier`} value={donnee} />
    </div>
  );
}
