// Les champs de l'identité de l'espace, partagés par l'installation et l'admin (onglets Identité et Google).
import { COULEURS, NOM_DEFAUT, type Marque } from '@/lib/marque';

function ChampFichier({ nom, label, aide, version, m }: { nom: 'logo' | 'icone' | 'partage'; label: string; aide: string; version: string | null; m: Marque }) {
  const apercu = version ? `/api/marque/${nom}?v=${version}` : null;
  return (
    <div className="champ">
      <span>{label}</span>
      <div className={`fichier-marque fichier-${nom}`}>
        {apercu ? <img src={apercu} alt="" /> : <i style={nom === 'icone' ? { background: m.couleur } : undefined} />}
        <input className="input" name={nom} type="file" accept="image/png,image/jpeg,image/webp" />
      </div>
      <small>{aide}{version ? ' Leave empty to keep the current image.' : ''}</small>
      {version ? <label className="case"><input type="checkbox" name={`retirer_${nom}`} /><span>Remove</span></label> : null}
    </div>
  );
}

export default function ChampsMarque({ m, partie }: { m: Marque; partie: 'installation' | 'identite' | 'seo' }) {
  if (partie === 'seo') {
    return (
      <>
        <label className="champ">
          <span>Title on Google</span>
          <input className="input" name="seo_titre" maxLength={60} defaultValue={m.seoTitre} placeholder={m.nom} />
          <small>60 characters max. Empty: your brand name.</small>
        </label>
        <label className="champ">
          <span>Description on Google</span>
          <textarea className="textarea" name="seo_description" maxLength={160} rows={3} defaultValue={m.seoDescription} placeholder={m.description || 'What your students will learn, in one or two sentences.'} />
          <small>160 characters max. Empty: your space description.</small>
        </label>
        <ChampFichier nom="partage" label="Share image" m={m} version={m.partage}
          aide="Shown when a link to your space is shared (WhatsApp, LinkedIn, X…). 1200 × 630 px, 2 MB max." />
        <label className="case">
          <input type="checkbox" name="indexer" defaultChecked={m.indexer} />
          <span>Let Google find my sales page. Courses and the Community always stay private.</span>
        </label>
        <input type="hidden" name="partie" value="seo" />
      </>
    );
  }
  const autre = !COULEURS.some((c) => c.valeur === m.couleur);
  return (
    <>
      <label className="champ"><span>Brand name</span><input className="input" name="nom" required maxLength={60} defaultValue={m.nom === NOM_DEFAUT ? '' : m.nom} placeholder="My brand" /></label>
      <label className="champ">
        <span>Description</span>
        <textarea className="textarea" name="description" maxLength={150} rows={2} defaultValue={m.description} placeholder="What your students will learn, in one sentence." />
        <small>150 characters max. Shown on the sales page, the login page and invites.</small>
      </label>
      <ChampFichier nom="logo" label="Logo" m={m} version={m.logo} aide="PNG, JPEG or WebP, ideally square, 1 MB max." />
      {partie === 'identite' ? (
        <ChampFichier nom="icone" label="Tab icon" m={m} version={m.icone}
          aide="The small image in the browser tab and on phone home screens. Square, 512 × 512 px, 1 MB max. Empty: the logo." />
      ) : null}
      <div className="champ">
        <span>Button color</span>
        <div className="nuancier">
          {COULEURS.map((c) => (
            <label key={c.valeur}><input type="radio" name="couleur" value={c.valeur} defaultChecked={m.couleur === c.valeur} /><i style={{ background: c.valeur }} />{c.nom}</label>
          ))}
          <label><input type="radio" name="couleur" value="autre" defaultChecked={autre} /><i style={{ background: autre ? m.couleur : 'var(--fill)' }} />Other</label>
        </div>
        <input className="input" name="couleur_autre" defaultValue={autre ? m.couleur : ''} placeholder="#333333" maxLength={7} style={{ maxWidth: 160, marginTop: 8 }} />
      </div>
      <label className="champ"><span>Support email</span><input className="input" name="email_support" type="email" defaultValue={m.emailSupport ?? ''} placeholder="hello@example.com" /></label>
      {partie === 'identite' ? (
        <label className="champ">
          <span>Footer links</span>
          <textarea className="textarea" name="liens" rows={4} defaultValue={m.liens.map((l) => `${l.nom} | ${l.url}`).join('\n')} placeholder={'YouTube | https://youtube.com/@me\nWebsite | https://example.com'} />
          <small>One link per line: a name, a bar, then the URL.</small>
        </label>
      ) : null}
      <input type="hidden" name="partie" value={partie} />
    </>
  );
}
