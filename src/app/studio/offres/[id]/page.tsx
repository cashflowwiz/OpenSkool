import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { tags } from '@/lib/studio/contacts';
import { direCommission, lireCommission, lireProgramme } from '@/lib/studio/affiliation/programme';
import { sequencesAuChoix } from '@/lib/studio/messages/sequences';
import { phrasePrix } from '@/lib/studio/ventes/calcul';
import { lireOffre, prixDeLOffre, type Offre, type PrixOffre } from '@/lib/studio/ventes/catalogue';
import { placesPrises } from '@/lib/studio/ventes/lecture';
import { DEVISES, lireReglagesVentes } from '@/lib/studio/ventes/reglages';
import Ajout from '@/components/Ajout';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import ChampImage from '@/components/ChampImage';
import Confirmer from '@/components/Confirmer';
import FormAdmin from '@/components/FormAdmin';
import Onglets from '@/components/Onglets';
import ChampsCommission from '@/components/studio/ventes/ChampsCommission';
import ChampsPrix from '@/components/studio/ventes/ChampsPrix';
import ListeFichiers from '@/components/studio/ventes/ListeFichiers';
import { archiverOffre, archiverPrix, changerPrix, enregistrerAcces, enregistrerCommission, enregistrerDetails, enregistrerLimite, nouveauPrix } from '../actions';
import '@/components/studio/ventes/admin.css';
import Retour from '@/components/Retour';

export const metadata = { title: 'Offer' };
const ONGLETS = [{ id: 'prices', label: 'Prices' }, { id: 'access', label: 'What buyers get' }, { id: 'details', label: 'Details' }, { id: 'limit', label: 'Sales limit' }, { id: 'commission', label: 'Affiliates' }];

export default async function FicheOffre({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string }> }) {
  await exigerAdmin();
  const o = await lireOffre((await params).id);
  if (!o) notFound();
  const demande = (await searchParams).onglet;
  const onglet = ONGLETS.some((x) => x.id === demande) ? demande! : 'prices';
  const cache = <input type="hidden" name="offre" value={o.id} />;
  return (
    <>
      <Retour href="/studio/offres">Offers</Retour>
      <div className="entete-page">
        <h1 className="titre-page">{o.name} {o.archived_at ? <span className="badge orange">Archived</span> : null}</h1>
        {o.archived_at ? <form action={archiverOffre}>{cache}<input type="hidden" name="vers" value="actif" /><BoutonEnvoi className="btn">Restore</BoutonEnvoi></form>
          : <Confirmer action={archiverOffre} champs={{ offre: o.id }} label="Archive" question="Stop selling it? Buyers keep their access." oui="Archive offer" enCours="Archiving…" classe="btn discret sm" />}
      </div>
      <Onglets base={`/studio/offres/${o.id}`} actif={onglet} onglets={ONGLETS} />
      {onglet === 'prices' ? <Prix o={o} /> : onglet === 'access' ? <Acces o={o} /> : (
        <div className="carte pad va-etroit">
          {onglet === 'details' ? (
            <FormAdmin action={enregistrerDetails}>{cache}
              <label className="champ"><span>Name</span><input className="input" name="name" required maxLength={120} defaultValue={o.name} /></label>
              <label className="champ"><span>Description <em>(optional)</em></span><textarea className="textarea" name="description" maxLength={5000} defaultValue={o.description} /></label>
              <label className="champ"><span>Type</span><select className="select" name="kind" defaultValue={o.kind}><option value="digital">Digital</option><option value="physical">Shipped to the buyer</option></select><small>A shipped product asks for an address at checkout.</small></label>
              <ChampImage nom="image" label="Image" valeur={o.image_url} />
            </FormAdmin>
          ) : onglet === 'limit' ? (
            <FormAdmin action={enregistrerLimite}>{cache}
              <label className="champ"><span>Stop selling after <em>(optional)</em></span><input className="input" name="sales_limit" inputMode="numeric" placeholder="No limit" defaultValue={o.sales_limit ?? ''} /><small>{await placesPrises(q, o.id)} sold so far. A fully refunded sale frees its spot.</small></label>
            </FormAdmin>
          ) : <Commission o={o} cache={cache} />}
        </div>
      )}
    </>
  );
}

async function Commission({ o, cache }: { o: Offre; cache: React.ReactNode }) {
  const p = await lireProgramme();
  return <FormAdmin action={enregistrerCommission}>{cache}<ChampsCommission commission={lireCommission(o.commission)} programme={direCommission(p.commission)} /></FormAdmin>;
}

async function Prix({ o }: { o: Offre }) {
  const [prix, r] = await Promise.all([prixDeLOffre(o.id), lireReglagesVentes()]);
  const actifs = prix.filter((p) => !p.archived_at), anciens = prix.filter((p) => p.archived_at);
  const detail = (p: PrixOffre) => [p.vendus ? `${p.vendus} sold` : 'Not sold yet', p.pages ? `on ${p.pages} ${p.pages === 1 ? 'page' : 'pages'}` : 'not on a page yet'].join(' · ');
  return (
    <>
      <div className="va-haut"><Ajout label="Add a price"><FormAdmin action={nouveauPrix} bouton="Add price"><input type="hidden" name="offre" value={o.id} /><ChampsPrix devises={DEVISES} devise={actifs[0]?.currency ?? r.devise} /></FormAdmin></Ajout></div>
      {actifs.length === 0 ? <div className="carte vide" style={{ marginBottom: 14 }}><b>No price yet</b>Add one to sell this offer.</div> : (
        <div className="carte" style={{ marginBottom: 14 }}>{actifs.map((p) => (
          <div key={p.id} className="va-ligne">
            <div className="t"><b>{phrasePrix({ ...p, offre: o.name })}</b><small>{p.label ? `${p.label} · ` : ''}{detail(p)}</small></div>
            <Ajout geste carte={false} label="Edit" titre="Edit this price"><FormAdmin action={changerPrix}><input type="hidden" name="prix" value={p.id} /><ChampsPrix devises={DEVISES} devise={p.currency} prix={p} />{p.vendus ? <p className="small muted">People who already bought keep the price they paid.</p> : null}</FormAdmin></Ajout>
            {p.pages ? <Confirmer action={archiverPrix} champs={{ prix: p.id }} label="Archive" question={`It leaves ${p.pages} ${p.pages === 1 ? 'page' : 'pages'}.`} oui="Archive price" enCours="Archiving…" classe="btn discret sm" />
              : <form action={archiverPrix}><input type="hidden" name="prix" value={p.id} /><BoutonEnvoi className="btn discret sm">Archive</BoutonEnvoi></form>}
          </div>
        ))}</div>
      )}
      {anciens.length ? (
        <details><summary className="small muted" style={{ cursor: 'pointer', marginBottom: 10 }}>{anciens.length} archived {anciens.length === 1 ? 'price' : 'prices'}</summary>
          <div className="carte">{anciens.map((p) => (
            <div key={p.id} className="va-ligne" data-eteint=""><div className="t"><b>{phrasePrix({ ...p, offre: o.name })}</b><small>{p.label ? `${p.label} · ` : ''}{p.vendus} sold</small></div>
              <form action={archiverPrix}><input type="hidden" name="prix" value={p.id} /><input type="hidden" name="vers" value="actif" /><BoutonEnvoi className="btn sm">Restore</BoutonEnvoi></form></div>
          ))}</div>
        </details>
      ) : null}
    </>
  );
}

async function Acces({ o }: { o: Offre }) {
  const [cours, etiquettes, sequences] = await Promise.all([q<{ id: string; title: string }>(`select id, title from products order by title`), tags(), sequencesAuChoix()]);
  const g = o.grants;
  const Cases = ({ nom, liste, choisis }: { nom: string; liste: { id: string; titre: string }[]; choisis?: string[] }) => (
    <div className="va-cases">{liste.map((x) => <label key={x.id} className="case"><input type="checkbox" name={nom} value={x.id} defaultChecked={choisis?.includes(x.id)} /><span>{x.titre}</span></label>)}</div>
  );
  return (
    <div className="carte pad va-etroit">
      <FormAdmin action={enregistrerAcces}>
        <input type="hidden" name="offre" value={o.id} />
        <fieldset className="va-bloc"><legend>Members area</legend>
          <label className="case"><input type="checkbox" name="whole_space" defaultChecked={g.whole_space} /><span>Every course</span></label>
          {cours.length ? <Cases nom="courses" liste={cours.map((c) => ({ id: c.id, titre: c.title }))} choisis={g.courses} /> : <Link className="lien small" href="/admin">Create a course</Link>}
        </fieldset>
        <fieldset className="va-bloc"><legend>Files</legend><ListeFichiers fichiers={g.files ?? []} /></fieldset>
        <fieldset className="va-bloc"><legend>Tags added to the buyer</legend>{etiquettes.length ? <Cases nom="tags" liste={etiquettes.map((t) => ({ id: t.id, titre: t.name }))} choisis={g.tags} /> : <Link className="lien small" href="/studio/contacts?onglet=tags">Create a tag</Link>}</fieldset>
        <fieldset className="va-bloc"><legend>Email sequences started</legend>{sequences.length ? <Cases nom="sequences" liste={sequences.map((s) => ({ id: s.id, titre: s.name }))} choisis={g.sequences} /> : <Link className="lien small" href="/studio/emails?onglet=sequences">Create a sequence</Link>}</fieldset>
      </FormAdmin>
    </div>
  );
}
