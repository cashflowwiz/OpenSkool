// Une étape de tunnel, telle que le visiteur la voit : sans la barre du studio ni celle de l'espace membre.
import type { Metadata, Viewport } from 'next';
import { notFound, redirect } from 'next/navigation';
import { utilisateurCourant } from '@/lib/auth';
import { siteUrl } from '@/lib/config';
import { cheminEtape } from '@/lib/studio/tunnels/parcours';
import { contextePublic, etapePublique } from '@/lib/studio/tunnels/publique';
import { estSombre, personnaliser, tousLesBlocs } from '@/lib/studio/tunnels/pages';
import Rendu from '@/components/studio/tunnels/Rendu';
import Vue from '@/components/studio/tunnels/Vue';
import BonDeCommande from '@/components/studio/ventes/BonDeCommande';
import BoutonsOffre from '@/components/studio/ventes/BoutonsOffre';
import RecuCommande from '@/components/studio/ventes/RecuCommande';

export async function metaPublique(tunnel: string, etape: string | null): Promise<Metadata> {
  const p = await etapePublique(tunnel, etape);
  if (!p) return { title: 'Page not found' };
  const s = p.etape.settings ?? {};
  // Sans titre choisi : le premier titre de la page, à défaut le nom du tunnel.
  const premier = [...tousLesBlocs(p.page.blocks)].find((b) => b.type === 'heading' && b.text.trim());
  const title = s.seo_title || (premier?.type === 'heading' ? personnaliser(premier.text, {}).replace(/\s+/g, ' ').trim().slice(0, 120) : '') || p.tunnel.name;
  const description = s.seo_description || undefined;
  const url = `${siteUrl()}${cheminEtape(p.tunnel.slug, p.etape.slug)}`;
  const indexable = s.indexable === true && p.etape.published;
  return {
    title: { absolute: title }, description: description ?? null, alternates: { canonical: url },
    robots: { index: indexable, follow: indexable },
    openGraph: { title, description, url, type: 'website' }, twitter: { card: 'summary', title, description },
  };
}

export async function ecranPublic(tunnel: string, etape: string | null): Promise<Viewport> {
  const p = await etapePublique(tunnel, etape);
  return { width: 'device-width', initialScale: 1, themeColor: p?.page.style.background ?? '#ffffff' };
}

export default async function PagePublique({ tunnel, etape, recherche }: { tunnel: string; etape: string | null; recherche: string }) {
  const p = await etapePublique(tunnel, etape);
  if (!p) notFound();
  // Une étape pas encore publiée ne s'ouvre que pour un administrateur.
  if (!p.etape.published && !(await utilisateurCourant())?.vraiAdmin) notFound();
  const { rediriger, contexte } = await contextePublic(p);
  if (rediriger) redirect(rediriger + recherche);
  const fond = p.page.style.background;
  return (
    <>
      {/* Le fond de la page va jusqu'aux bords du navigateur ; la couleur a été vérifiée (#rrggbb). */}
      <style>{`html,body{background:${fond};color-scheme:${estSombre(fond) ? 'dark' : 'light'}}`}</style>
      <main className="tp-publique">
        <Rendu page={p.page} ctx={{ ...contexte, vente: (b) => (b.type === 'checkout'
          ? p.etape.kind === 'checkout' ? <BonDeCommande etapeId={p.etape.id} bouton={b.button || undefined} /> : null
          : b.type === 'receipt' ? <RecuCommande funnelId={p.tunnel.id} />
          : p.etape.kind === 'upsell' || p.etape.kind === 'downsell' ? <BoutonsOffre etapeId={p.etape.id} oui={b.yes || undefined} non={b.no || undefined} /> : null) }} />
      </main>
      <Vue etape={p.etape.id} />
    </>
  );
}

/** Les paramètres de l'adresse, gardés quand une page en ouvre une autre (utm_*, lien d'affilié). */
export function rechercheDe(sp: Record<string, string | string[] | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) u.append(k, x);
  const s = u.toString();
  return s && s.length < 2000 ? `?${s}` : '';
}
