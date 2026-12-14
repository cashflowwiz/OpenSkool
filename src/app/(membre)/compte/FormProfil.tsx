'use client';
// Le profil : prénom (obligatoire), nom, photo, liens (réseaux et business), villes et pays, e-mails.
// La photo est recadrée en carré et réduite à 256 px en WebP dans le navigateur avant l'envoi.
import { useActionState, useEffect, useState } from 'react';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { majProfil, type EtatProfil } from '@/app/actions';

interface Lieu { ville: string; pays: string }

async function reduire(fichier: File): Promise<string> {
  const img = await createImageBitmap(fichier);
  const cote = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  c.getContext('2d')!.drawImage(img, (img.width - cote) / 2, (img.height - cote) / 2, cote, cote, 0, 0, 256, 256);
  return c.toDataURL('image/webp', 0.85);
}

export default function FormProfil({ id, email, prenom, nom, photo, liens, lieux, emails }: {
  id: string; email: string; prenom: string | null; nom: string | null; photo: string | null; liens: string[]; lieux: Lieu[]; emails: boolean;
}) {
  const [etat, agir] = useActionState(majProfil, {} as EtatProfil);
  const [mesLiens, setLiens] = useState<string[]>(liens.length ? liens : ['']);
  const [mesLieux, setLieux] = useState<Lieu[]>(lieux.length ? lieux : [{ ville: '', pays: '' }]);
  const [apercu, setApercu] = useState<string | null>(photo);
  const [donnee, setDonnee] = useState('');
  const [retirer, setRetirer] = useState(false);
  const [erreurPhoto, setErreurPhoto] = useState('');
  // Après l'enregistrement, React remet les champs à leurs valeurs par défaut : on les recale sur ce qui est enregistré.
  const cleLiens = JSON.stringify(liens), cleLieux = JSON.stringify(lieux);
  useEffect(() => { setLiens(liens.length ? liens : ['']); }, [cleLiens]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLieux(lieux.length ? lieux : [{ ville: '', pays: '' }]); }, [cleLieux]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setApercu(photo); setDonnee(''); }, [photo]);

  return (
    <form action={agir} className="form">
      <div className="profil-photo">
        {apercu ? <img className="avatar lg photo" src={apercu} alt="" /> : <span className="avatar lg">{(prenom?.[0] ?? email[0]).toUpperCase()}</span>}
        <div className="ligne">
          <label className="btn sm">
            {apercu ? 'Changer la photo' : 'Ajouter une photo'}
            <input type="file" accept="image/*" className="sr" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try { const d = await reduire(f); setApercu(d); setDonnee(d); setRetirer(false); setErreurPhoto(''); }
              catch { setErreurPhoto('Cette image ne se lit pas. Essayez un JPEG ou un PNG.'); }
            }} />
          </label>
          {apercu ? <button type="button" className="btn discret sm" onClick={() => { setApercu(null); setDonnee(''); setRetirer(true); }}>Retirer</button> : null}
        </div>
        <input type="hidden" name="photo" value={donnee} />
        <input type="hidden" name="retirer_photo" value={retirer ? '1' : ''} />
        {erreurPhoto ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{erreurPhoto}</span> : null}
      </div>

      <div className="deux-champs">
        <label className="champ">
          <span>Prénom</span>
          <input className="input" name="prenom" defaultValue={prenom ?? ''} maxLength={40} required autoComplete="given-name" />
        </label>
        <label className="champ">
          <span>Nom <em className="faint">facultatif</em></span>
          <input className="input" name="nom" defaultValue={nom ?? ''} maxLength={60} autoComplete="family-name" />
        </label>
      </div>

      <div className="champ">
        <span>Liens : réseaux, business <em className="faint">facultatif</em></span>
        {mesLiens.map((l, i) => (
          <div key={`${i}-${l}`} className="ligne serre">
            <input className="input" name="lien" defaultValue={l} inputMode="url" placeholder="https://" maxLength={300} />
            {mesLiens.length > 1 ? <button type="button" className="btn discret sm" aria-label="Retirer ce lien" onClick={() => setLiens(mesLiens.filter((_, k) => k !== i))}>Retirer</button> : null}
          </div>
        ))}
        {mesLiens.length < 8 ? <button type="button" className="btn discret sm ajout" onClick={() => setLiens([...mesLiens, ''])}>+ Ajouter un lien</button> : null}
      </div>

      <div className="champ">
        <span>Ville et pays <em className="faint">facultatif</em></span>
        {mesLieux.map((l, i) => (
          <div key={`${i}-${l.ville}-${l.pays}`} className="ligne serre">
            <input className="input" name="ville" defaultValue={l.ville} placeholder="Ville" maxLength={80} autoComplete="address-level2" />
            <input className="input" name="pays" defaultValue={l.pays} placeholder="Pays" maxLength={80} autoComplete="country-name" />
            {mesLieux.length > 1 ? <button type="button" className="btn discret sm" aria-label="Retirer ce lieu" onClick={() => setLieux(mesLieux.filter((_, k) => k !== i))}>Retirer</button> : null}
          </div>
        ))}
        {mesLieux.length < 5 ? <button type="button" className="btn discret sm ajout" onClick={() => setLieux([...mesLieux, { ville: '', pays: '' }])}>+ Ajouter un lieu</button> : null}
      </div>

      <label className="champ">
        <span>Adresse e-mail</span>
        <input className="input" value={email} readOnly disabled />
        <small>C&apos;est l&apos;adresse de vos achats. Elle n&apos;est jamais montrée aux autres membres. Pour la changer, écrivez-nous.</small>
      </label>
      <label className="case">
        <input type="checkbox" name="emails" defaultChecked={emails} />
        <span>Me prévenir par e-mail des nouvelles leçons et annonces</span>
      </label>
      <div className="ligne">
        <BoutonEnvoi enCours="Enregistrement…">Enregistrer</BoutonEnvoi>
        {etat.ok ? <span className="small" style={{ color: 'var(--green)' }}>Enregistré.</span> : null}
        {etat.erreur ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{etat.erreur}</span> : null}
        <a className="lien small" href={`/membres/${id}`}>Voir mon profil</a>
      </div>
    </form>
  );
}
