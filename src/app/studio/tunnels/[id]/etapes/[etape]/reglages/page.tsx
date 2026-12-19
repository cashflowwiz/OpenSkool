import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { siteUrl } from '@/lib/config';
import { tags } from '@/lib/studio/contacts';
import { sequencesAuChoix } from '@/lib/studio/messages/sequences';
import { NOMS_GENRE } from '@/lib/studio/tunnels/modeles';
import { contient } from '@/lib/studio/tunnels/pages';
import { suivante } from '@/lib/studio/tunnels/parcours';
import { lireEtape, lireEtapes, lireTunnel, prixAuChoix, prixDeEtape, type EtapeComplete, type Etape } from '@/lib/studio/tunnels/etapes';
import Onglets from '@/components/Onglets';
import FormReglages from '@/components/studio/tunnels/FormReglages';
import { ChampsPrix, ChampsSuite, SansOffre } from '@/components/studio/tunnels/ChampsReglages';
import { reglerEtape, reglerInscription, reglerOffre, reglerPrix, reglerReferencement } from '../../../../actions';
import '@/components/studio/tunnels/tunnels.css';
import Retour from '@/components/Retour';

type P = { params: Promise<{ id: string; etape: string }>; searchParams: Promise<{ onglet?: string }> };
export const metadata = { title: 'Step settings' };

export default async function ReglagesEtape({ params, searchParams }: P) {
  await exigerAdmin();
  const [{ id, etape }, sp] = await Promise.all([params, searchParams]);
  const [t, e] = await Promise.all([lireTunnel(id), lireEtape(etape)]);
  if (!t || !e || e.funnel_id !== t.id) notFound();
  const etapes = await lireEtapes(t.id);
  const onglets = [
    // Une inscription se règle là où la page porte un formulaire, quel que soit le genre de l'étape.
    ...(e.kind === 'optin' || contient(e.page, 'optin') || (e.draft && contient(e.draft, 'optin')) ? [{ id: 'signup', label: 'Sign-up' }] : []),
    ...(e.kind === 'checkout' ? [{ id: 'prices', label: 'Prices' }] : []),
    ...(e.kind === 'upsell' || e.kind === 'downsell' ? [{ id: 'offer', label: 'Offer' }] : []),
    { id: 'general', label: 'Name and address' }, { id: 'search', label: 'Search engines' },
  ];
  const onglet = onglets.some((o) => o.id === sp.onglet) ? sp.onglet! : onglets[0].id;
  const base = `/studio/tunnels/${t.id}/etapes/${e.id}`;
  const champs = { id: e.id, tunnel: t.id };
  const s = e.settings ?? {};
  return (
    <>
      <Retour href={`/studio/tunnels/${t.id}`}>{t.name}</Retour>
      <div className="entete-page">
        <h1 className="titre-page">{e.name}{e.name === NOMS_GENRE[e.kind] ? null : <span className="badge">{NOMS_GENRE[e.kind]}</span>}</h1>
        <Link href={base} className="btn">Edit page</Link>
      </div>
      <Onglets base={`${base}/reglages`} actif={onglet} onglets={onglets} />
      <div className="tn-colonne">
        {onglet === 'signup' ? <Inscription e={e} etapes={etapes} champs={champs} />
          : onglet === 'prices' ? <Prix e={e} champs={champs} />
            : onglet === 'offer' ? <Offre e={e} etapes={etapes} champs={champs} />
              : onglet === 'general' ? (
                <div className="carte pad">
                  <FormReglages action={reglerEtape} champs={champs}>
                    <label className="champ"><span>Name</span><input className="input" name="name" defaultValue={e.name} maxLength={120} required /></label>
                    <label className="champ"><span>Address</span><input className="input" name="slug" defaultValue={e.slug} maxLength={60} required /><small>{siteUrl()}/f/{t.slug}/{e.slug}. Links already shared stop working if you change it.</small></label>
                  </FormReglages>
                </div>
              ) : (
                <div className="carte pad">
                  <FormReglages action={reglerReferencement} champs={champs}>
                    <label className="champ"><span>Title <em>(optional)</em></span><input className="input" name="seo_title" defaultValue={s.seo_title ?? ''} maxLength={120} placeholder="The first heading of the page" /></label>
                    <label className="champ"><span>Description <em>(optional)</em></span><textarea className="textarea" name="seo_description" defaultValue={s.seo_description ?? ''} maxLength={300} /><small>Shown by Google and when the link is shared.</small></label>
                    <label className="case"><input type="checkbox" name="indexable" defaultChecked={s.indexable === true} /><span>Let search engines show this page</span></label>
                  </FormReglages>
                </div>
              )}
      </div>
    </>
  );
}

type Vue = { e: EtapeComplete; champs: Record<string, string> };

async function Inscription({ e, etapes, champs }: Vue & { etapes: Etape[] }) {
  const [listeTags, sequences] = await Promise.all([tags(), sequencesAuChoix()]);
  const s = e.settings ?? {};
  return (
    <div className="carte pad">
      <FormReglages action={reglerInscription} champs={champs}>
        <ChampsSuite apres={s.after_optin ?? 'next'} adresse={s.redirect_url ?? ''} message={s.message ?? ''} suivante={suivante(etapes, e.id)?.name ?? null} />
        <div className="champ">
          <span>Tags to add</span>
          {listeTags.length ? <div className="tn-choix">{listeTags.map((t) => <label key={t.id}><input type="checkbox" name="tags" value={t.id} defaultChecked={s.tags?.includes(t.id)} /><span>{t.name}</span></label>)}</div> : null}
          <input key={listeTags.length} className="input" name="new_tags" aria-label="New tags" placeholder="New tags, separated by commas" maxLength={600} />
        </div>
        <label className="champ"><span>Sequence to start</span>
          <select className="select" name="sequence" defaultValue={sequences.some((x) => x.id === s.sequence) ? s.sequence! : ''}>
            <option value="">None</option>
            {sequences.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          {sequences.length ? null : <small><Link href="/studio/emails" className="lien">Create a sequence</Link> to send emails after each sign-up.</small>}
        </label>
        <label className="case"><input type="checkbox" name="double_optin" defaultChecked={s.double_optin === true} /><span>Ask to confirm the address by email before sending anything else</span></label>
      </FormReglages>
    </div>
  );
}

async function Prix({ e, champs }: Vue) {
  const [prix, choisis] = await Promise.all([prixAuChoix(), prixDeEtape(e.id)]);
  if (!prix.length) return <SansOffre />;
  return <div className="carte pad"><FormReglages action={reglerPrix} champs={champs}><ChampsPrix prix={prix} choisis={choisis} /></FormReglages></div>;
}

async function Offre({ e, etapes, champs }: Vue & { etapes: Etape[] }) {
  const [prix, choisis] = await Promise.all([prixAuChoix(), prixDeEtape(e.id)]);
  if (!prix.length) return <SansOffre />;
  const s = e.settings ?? {};
  const apres = etapes.slice(etapes.findIndex((x) => x.id === e.id) + 1);
  const ordre = (d: 'yes' | 'no') => suivante(etapes.map((x) => (x.id === e.id ? { ...x, settings: {} } : x)), e.id, d)?.name ?? 'end of the funnel';
  const retenu = choisis.find((c) => c.role === 'main' && prix.some((p) => p.id === c.price_id))?.price_id ?? '';
  const etape = (nom: 'yes_step' | 'no_step', label: string, d: 'yes' | 'no') => (
    <label className="champ"><span>{label}</span>
      <select className="select" name={nom} defaultValue={apres.some((x) => x.id === s[nom]) ? s[nom]! : ''}>
        <option value="">Follow the order of the steps ({ordre(d)})</option>
        {apres.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    </label>
  );
  return (
    <div className="carte pad">
      <FormReglages action={reglerOffre} champs={champs}>
        <label className="champ"><span>Price offered</span>
          <select className="select" name="price" defaultValue={retenu}><option value="">Choose a price</option>{prix.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}</select>
          <small>Charged in one click, on the card used for the order.</small></label>
        <div className="grille-2">{etape('yes_step', 'After a yes', 'yes')}{etape('no_step', 'After a no', 'no')}</div>
      </FormReglages>
    </div>
  );
}
