'use client';
// Les fichiers donnés par une offre : un nom et un lien https chacun.
import { useState } from 'react';

export default function ListeFichiers({ fichiers }: { fichiers: { name: string; url: string }[] }) {
  const [liste, setListe] = useState(fichiers.map((f, i) => ({ ...f, cle: i })));
  const ajouter = () => setListe((l) => [...l, { name: '', url: '', cle: (l.at(-1)?.cle ?? 0) + 1 }]);
  return (
    <>
      {liste.map((f) => (
        <div key={f.cle} className="va-fichier">
          <input className="input" name="file_name" aria-label="File name" placeholder="Workbook" maxLength={120} defaultValue={f.name} />
          <input className="input" name="file_url" aria-label="Link" type="url" placeholder="https://files.example.com/workbook.pdf" maxLength={500} defaultValue={f.url} />
          <button type="button" className="btn discret sm" onClick={() => setListe((l) => l.filter((x) => x.cle !== f.cle))}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn sm" style={{ justifySelf: 'start' }} onClick={ajouter}>Add a file</button>
    </>
  );
}
