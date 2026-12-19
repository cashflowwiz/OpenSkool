// L'éditeur de la page d'une étape.
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { champsPersonnalises } from '@/lib/studio/contacts-outils/champs';
import { tousLesBlocs } from '@/lib/studio/tunnels/pages';
import { cheminEtape, suivante } from '@/lib/studio/tunnels/parcours';
import { lireEtape, lireEtapes, lireTunnel, prixAuChoix, prixDeEtape } from '@/lib/studio/tunnels/etapes';
import Editeur from '@/components/studio/tunnels/Editeur';
import BonDeCommande from '@/components/studio/ventes/BonDeCommande';
import BoutonsOffre from '@/components/studio/ventes/BoutonsOffre';
import { RecuApercu } from '@/components/studio/ventes/RecuCommande';
import '@/components/studio/tunnels/tunnels.css';

type P = { params: Promise<{ id: string; etape: string }> };
export const metadata = { title: 'Edit page' };

export default async function EditerPage({ params }: P) {
  await exigerAdmin();
  const { id, etape } = await params;
  const [t, e] = await Promise.all([lireTunnel(id), lireEtape(etape)]);
  if (!t || !e || e.funnel_id !== t.id) notFound();
  const maintenant = Date.now();
  const [etapes, champs, prix, choisis] = await Promise.all([lireEtapes(t.id), champsPersonnalises(), prixAuChoix(), prixDeEtape(e.id)]);
  const b = [...tousLesBlocs((e.draft ?? e.page).blocks)].find((x) => x.type === 'checkout' || x.type === 'offer');
  const suite = suivante(etapes, e.id);
  return (
    <Editeur
      key={e.id} etapeId={e.id} nom={e.name} genre={e.kind} publiee={e.published} maintenant={maintenant}
      chemin={cheminEtape(t.slug, e.slug)} retour={{ href: `/studio/tunnels/${t.id}`, nom: t.name }} reglages={`/studio/tunnels/${t.id}/etapes/${e.id}/reglages`}
      page={e.page} brouillon={e.draft} suivante={suite ? cheminEtape(t.slug, suite.slug) : null}
      etapes={etapes.map((x) => ({ id: x.id, nom: x.name, publiee: x.published, chemin: cheminEtape(t.slug, x.slug) }))}
      champs={champs} prix={prix} prixChoisi={choisis.some((c) => c.role === 'main' && prix.some((p) => p.id === c.price_id))} delaiJours={t.settings?.deadline?.days ?? null}
      vente={e.kind === 'checkout' ? <BonDeCommande etapeId={e.id} bouton={(b?.type === 'checkout' && b.button) || undefined} apercu />
        : e.kind === 'upsell' || e.kind === 'downsell' ? <BoutonsOffre etapeId={e.id} oui={(b?.type === 'offer' && b.yes) || undefined} non={(b?.type === 'offer' && b.no) || undefined} apercu />
          : e.kind === 'thankyou' ? <RecuApercu funnelId={t.id} /> : null}
    />
  );
}
