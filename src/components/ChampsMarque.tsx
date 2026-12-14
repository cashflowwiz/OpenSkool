// Les champs de l'identité de l'espace, partagés par l'installation et l'admin (onglets Identité et Google).
import { COULEURS, type Marque } from '@/lib/marque';

function ChampFichier({ nom, label, aide, version, m }: { nom: 'logo' | 'icone' | 'partage'; label: string; aide: string; version: string | null; m: Marque }) {
  const apercu = version ? `/api/marque/${nom}?v=${version}` : null;
  return (
    <div className="champ">
      <span>{label}</span>
      <div className={`fichier-marque fichier-${nom}`}>
        {apercu ? <img src={apercu} alt="" /> : <i style={nom === 'icone' ? { background: m.couleur } : undefined} />}
        <input className="input" name={nom} type="file" accept="image/png,image/jpeg,image/webp" />
      </div>
      <small>{aide}{version ? ' Laissez vide pour garder l\'image actuelle.' : ''}</small>
      {version ? <label className="case"><input type="checkbox" name={`retirer_${nom}`} /><span>Retirer</span></label> : null}
    </div>
  );
}

export default function ChampsMarque({ m, partie }: { m: Marque; partie: 'installation' | 'identite' | 'seo' }) {
  if (partie === 'seo') {
    return (
      <>
        <label className="champ">
          <span>Titre sur Google</span>
          <input className="input" name="seo_titre" maxLength={60} defaultValue={m.seoTitre} placeholder={m.nom} />
          <small>60 caractères au plus. Vide : le nom de l&apos;espace.</small>
        </label>
        <label className="champ">
          <span>Description sur Google</span>
          <textarea className="textarea" name="seo_description" maxLength={160} rows={3} defaultValue={m.seoDescription} placeholder={m.description || 'Ce que vos élèves vont apprendre, en une ou deux phrases.'} />
          <small>160 caractères au plus. Vide : la description de l&apos;espace.</small>
        </label>
        <ChampFichier nom="partage" label="Image de partage" m={m} version={m.partage}
          aide="Montrée quand un lien vers votre espace est partagé (WhatsApp, LinkedIn, X…). 1200 × 630 px, 2 Mo au plus." />
        <label className="case">
          <input type="checkbox" name="indexer" defaultChecked={m.indexer} />
          <span>Laisser Google trouver ma page de vente. Les formations et la Communauté restent toujours privées.</span>
        </label>
        <input type="hidden" name="partie" value="seo" />
      </>
    );
  }
  const autre = !COULEURS.some((c) => c.valeur === m.couleur);
  return (
    <>
      <label className="champ"><span>Nom de votre espace</span><input className="input" name="nom" required maxLength={60} defaultValue={m.nom} placeholder="Mon école" /></label>
      <label className="champ">
        <span>Description</span>
        <textarea className="textarea" name="description" maxLength={150} rows={2} defaultValue={m.description} placeholder="Ce que vos élèves vont apprendre, en une phrase." />
        <small>150 caractères au plus. Montrée à la connexion et sur les invitations.</small>
      </label>
      <ChampFichier nom="logo" label="Logo" m={m} version={m.logo} aide="PNG, JPEG ou WebP, carré de préférence, 1 Mo au plus." />
      {partie === 'identite' ? (
        <ChampFichier nom="icone" label="Icône d'onglet" m={m} version={m.icone}
          aide="La petite image de l'onglet du navigateur et de l'écran d'accueil du téléphone. Carrée, 512 × 512 px, 1 Mo au plus. Vide : le logo." />
      ) : null}
      <div className="champ">
        <span>Couleur des boutons</span>
        <div className="nuancier">
          {COULEURS.map((c) => (
            <label key={c.valeur}><input type="radio" name="couleur" value={c.valeur} defaultChecked={m.couleur === c.valeur} /><i style={{ background: c.valeur }} />{c.nom}</label>
          ))}
          <label><input type="radio" name="couleur" value="autre" defaultChecked={autre} /><i style={{ background: autre ? m.couleur : 'var(--fill)' }} />Autre</label>
        </div>
        <input className="input" name="couleur_autre" defaultValue={autre ? m.couleur : ''} placeholder="#333333" maxLength={7} style={{ maxWidth: 160, marginTop: 8 }} />
      </div>
      <label className="champ"><span>Adresse du service client</span><input className="input" name="email_support" type="email" defaultValue={m.emailSupport ?? ''} placeholder="bonjour@exemple.com" /></label>
      {partie === 'identite' ? (
        <label className="champ">
          <span>Liens du pied de page</span>
          <textarea className="textarea" name="liens" rows={4} defaultValue={m.liens.map((l) => `${l.nom} | ${l.url}`).join('\n')} placeholder={'YouTube | https://youtube.com/@moi\nSite | https://exemple.com'} />
          <small>Un lien par ligne : un nom, une barre, l&apos;adresse.</small>
        </label>
      ) : null}
      <input type="hidden" name="partie" value={partie} />
    </>
  );
}
