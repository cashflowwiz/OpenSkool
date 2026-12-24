// La racine du site : la page de vente si le formateur l'a allumée (admin, onglet Page de vente), sinon l'espace membre.
// Un domaine venu de systeme.io continue d'ouvrir la page qu'il montrait là-bas.
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { after, connection } from 'next/server';
import { headers } from 'next/headers';
import { utilisateurCourant } from '@/lib/auth';
import { ipDe } from '@/lib/securite';
import { accueilRepris } from '@/lib/studio/reprise/liens';
import { noterTrafic } from '@/lib/trafic';
import Vente from '@/components/Vente';
import { marque, vente } from '@/lib/marque';
import { rechercheDe } from './f/PagePublique';

export async function generateMetadata(): Promise<Metadata> {
  const [v, m] = await Promise.all([vente(), marque()]);
  if (!v.active) return {};
  const titre = m.seoTitre || (v.titre ? `${v.titre} · ${m.nom}` : m.nom);
  const description = (m.seoDescription || v.accroche || m.description).slice(0, 160) || undefined;
  return {
    title: { absolute: titre }, description, alternates: { canonical: '/' },
    // Next remplace l'objet openGraph de la mise en page : le nom du site et l'image de partage se redonnent ici.
    openGraph: {
      title: titre, description, url: '/', siteName: m.nom, type: 'website', locale: 'en_US',
      images: m.partage ? [{ url: `/api/marque/partage?v=${m.partage}`, width: 1200, height: 630 }] : undefined,
    },
    robots: { index: m.indexer, follow: m.indexer },
  };
}

// Rendue à chaque visite : la protection des scripts pose un nonce neuf par page, qu'une page figée n'aurait pas.
export default async function Racine({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const [v, m] = await Promise.all([vente(), marque()]);
  if (!v.active) {
    // Une personne connectée va droit à son espace.
    const ici = (await utilisateurCourant()) ? null : await accueilRepris();
    redirect(ici ? `${ici}${rechercheDe(await searchParams)}` : '/accueil');
  }
  // Le visiteur est compté après la réponse (onglet Activité de l'admin) : la page n'attend pas la base.
  const h = await headers();
  const ip = ipDe(h), ua = h.get('user-agent'), pre = h.get('next-router-prefetch') !== null || h.get('purpose') === 'prefetch';
  after(() => noterTrafic('vente', ip, ua, pre).catch(() => {}));
  return <Vente v={v} m={m} />;
}
