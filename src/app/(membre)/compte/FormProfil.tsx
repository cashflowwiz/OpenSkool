'use client';
// Le profil : prénom (obligatoire), nom, photo, liens (réseaux et business), villes et pays, e-mails.
// La photo est recadrée en carré et réduite à 256 px en WebP dans le navigateur avant l'envoi.
import { useActionState, useEffect, useRef, useState } from 'react';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { garderSaisie } from '@/components/garderSaisie';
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
  // Enregistré : les champs reprennent les valeurs gardées, listes et photo comprises.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (etat.ok) form.current?.reset(); }, [etat]);
  const cleLiens = JSON.stringify(liens), cleLieux = JSON.stringify(lieux);
  useEffect(() => { setLiens(liens.length ? liens : ['']); }, [cleLiens]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLieux(lieux.length ? lieux : [{ ville: '', pays: '' }]); }, [cleLieux]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setApercu(photo); setDonnee(''); }, [photo]);

  return (
    <form ref={form} action={agir} onSubmit={garderSaisie(agir)} className="form">
      <div className="profil-photo">
        {apercu ? <img className="avatar lg photo" src={apercu} alt="" /> : <span className="avatar lg">{(prenom?.[0] ?? email[0]).toUpperCase()}</span>}
        <div className="ligne">
          <label className="btn sm">
            {apercu ? 'Change photo' : 'Add a photo'}
            <input type="file" accept="image/*" className="sr" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try { const d = await reduire(f); setApercu(d); setDonnee(d); setRetirer(false); setErreurPhoto(''); }
              catch { setErreurPhoto('We can’t read this image. Try a JPEG or a PNG.'); }
            }} />
          </label>
          {apercu ? <button type="button" className="btn discret sm" onClick={() => { setApercu(null); setDonnee(''); setRetirer(true); }}>Remove</button> : null}
        </div>
        <input type="hidden" name="photo" value={donnee} />
        <input type="hidden" name="retirer_photo" value={retirer ? '1' : ''} />
        {erreurPhoto ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{erreurPhoto}</span> : null}
      </div>

      <div className="deux-champs">
        <label className="champ">
          <span>First name</span>
          <input className="input" name="prenom" defaultValue={prenom ?? ''} maxLength={40} required autoComplete="given-name" />
        </label>
        <label className="champ">
          <span>Last name <em className="faint">optional</em></span>
          <input className="input" name="nom" defaultValue={nom ?? ''} maxLength={60} autoComplete="family-name" />
        </label>
      </div>

      <div className="champ">
        <span>Links: socials, business <em className="faint">optional</em></span>
        {mesLiens.map((l, i) => (
          <div key={`${i}-${l}`} className="ligne serre">
            <input className="input" name="lien" defaultValue={l} inputMode="url" placeholder="https://" maxLength={300} />
            {mesLiens.length > 1 ? <button type="button" className="btn discret sm" aria-label="Remove this link" onClick={() => setLiens(mesLiens.filter((_, k) => k !== i))}>Remove</button> : null}
          </div>
        ))}
        {mesLiens.length < 8 ? <button type="button" className="btn discret sm ajout" onClick={() => setLiens([...mesLiens, ''])}>+ Add a link</button> : null}
      </div>

      <div className="champ">
        <span>City and country <em className="faint">optional</em></span>
        {mesLieux.map((l, i) => (
          <div key={`${i}-${l.ville}-${l.pays}`} className="ligne serre">
            <input className="input" name="ville" defaultValue={l.ville} placeholder="City" maxLength={80} autoComplete="address-level2" />
            <input className="input" name="pays" defaultValue={l.pays} placeholder="Country" maxLength={80} autoComplete="country-name" />
            {mesLieux.length > 1 ? <button type="button" className="btn discret sm" aria-label="Remove this location" onClick={() => setLieux(mesLieux.filter((_, k) => k !== i))}>Remove</button> : null}
          </div>
        ))}
        {mesLieux.length < 5 ? <button type="button" className="btn discret sm ajout" onClick={() => setLieux([...mesLieux, { ville: '', pays: '' }])}>+ Add a location</button> : null}
      </div>

      <label className="champ">
        <span>Email address</span>
        <input className="input" value={email} readOnly disabled />
        <small>This is the email you purchased with. It is never shown to other members. To change it, contact us.</small>
      </label>
      <label className="case">
        <input type="checkbox" name="emails" defaultChecked={emails} />
        <span>Email me about new lessons and announcements</span>
      </label>
      <div className="ligne">
        <BoutonEnvoi enCours="Saving…">Save</BoutonEnvoi>
        {etat.ok ? <span className="small" style={{ color: 'var(--green)' }}>Saved.</span> : null}
        {etat.erreur ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{etat.erreur}</span> : null}
        <a className="lien small" href={`/membres/${id}`}>View my profile</a>
      </div>
    </form>
  );
}
