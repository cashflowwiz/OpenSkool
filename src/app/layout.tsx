import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import Analytics from '@/components/Analytics';
import { marque, adresseIcone, COULEUR_DEFAUT, estCouleur } from '@/lib/marque';
import { siteUrl } from '@/lib/config';
import { installationFaite } from '@/lib/installation';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const m = await marque();
  const description = (m.seoDescription || m.description).slice(0, 160) || undefined;
  const icone = adresseIcone(m);
  // Par défaut aucune page n'est indexée : seule la page publique (la page de vente) peut l'être, si le formateur le veut.
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: m.nom, template: `%s · ${m.nom}` },
    description,
    robots: { index: false, follow: false },
    icons: { icon: icone, apple: icone },
    openGraph: {
      siteName: m.nom, type: 'website', locale: 'en_US', description,
      images: m.partage ? [{ url: `/api/marque/partage?v=${m.partage}`, width: 1200, height: 630 }] : undefined,
    },
    twitter: { card: m.partage ? 'summary_large_image' : 'summary' },
  };
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#000' }, { color: '#f5f5f7' }] };

// Les pages ouvertes avant la fin de l'installation : l'installation elle-même et la connexion du formateur.
const AVANT_INSTALLATION = /^\/(installation|connexion)(\/|$)/;
// Les pages dont l'adresse peut porter un jeton (installation et son code ; connexion et son lien, dont la suite peut être
// une invitation ; désinscription ; invitation ; espace des affiliés ; liens des e-mails ; retour de paiement) : aucun pixel de mesure n'y est posé,
// sinon l'adresse entière, jeton compris, partirait chez Google, Meta ou TikTok.
const PAGES_A_JETON = /^\/(installation|connexion|desinscription|invitation|affiliation|e|paiement)(\/|$)/;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const h = await headers();
  const chemin = h.get('x-chemin');
  if (!(await installationFaite()) && !AVANT_INSTALLATION.test(chemin ?? '/')) redirect('/installation');
  const pixels = chemin !== null && !PAGES_A_JETON.test(chemin);
  // Le mode clair ou sombre choisi par le bouton de la barre du haut (src/components/BoutonTheme.tsx).
  const t = (await cookies()).get('theme')?.value;
  const theme = t === 'light' || t === 'dark' ? t : undefined;
  const m = await marque();
  // La couleur d'accent de la marque, en mode clair ; le mode sombre garde ses boutons clairs, lisibles sur le noir.
  const accent = estCouleur(m.couleur) && m.couleur.toLowerCase() !== COULEUR_DEFAUT ? m.couleur : null;
  return (
    <html lang="en" data-theme={theme}>
      <body>
        {accent ? (
          <style>{`:root:not([data-theme="dark"]){--tint:${accent};--tint-hover:${accent};--tint-ink:${accent};--on-tint:#fff}@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--tint:#f5f5f7;--tint-hover:#d1d1d6;--tint-ink:#f5f5f7;--on-tint:#000}}`}</style>
        ) : null}
        {children}
        {pixels ? <Analytics nonce={h.get('x-nonce') ?? undefined} /> : null}
      </body>
    </html>
  );
}
