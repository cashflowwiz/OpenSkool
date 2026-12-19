// Les pages de paiement ne s'indexent pas, et leur adresse (qui peut porter un jeton) ne part chez personne.
export const metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default function PaiementLayout({ children }: { children: React.ReactNode }) {
  return children;
}
