// Le studio : l'administration du marketing et de la vente (contacts, tunnels, offres, ventes, e-mails, SMS,
// automatisations, affiliés). Réservé aux administrateurs ; l'espace membre garde son admin (/admin), qui prend la place
// du studio quand le site n'ouvre que lui (src/lib/outils.ts).
import { redirect } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { studioOuvert } from '@/lib/outils';
import StudioNav from '@/components/studio/StudioNav';
import './studio.css';

export const metadata = { title: { default: 'Studio', template: '%s · Studio' } };

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  await exigerAdmin();
  if (!(await studioOuvert())) redirect('/admin');
  return (
    <>
      <StudioNav />
      <main className="page studio">{children}</main>
    </>
  );
}
