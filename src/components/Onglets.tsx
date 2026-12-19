// Des onglets en liens : chaque onglet a sa propre adresse, le contenu d'un seul s'affiche.
import Link from 'next/link';
import NavOnglets from './NavOnglets';

export default function Onglets({ base, actif, onglets, param = 'onglet', extra }: { base: string; actif: string; onglets: { id: string; label: string; compte?: number }[]; param?: string; extra?: string }) {
  return (
    <NavOnglets actif={actif}>
      {onglets.map((o) => (
        <Link key={o.id} href={`${base}?${extra ? `${extra}&` : ''}${param}=${o.id}`} role="tab" aria-selected={o.id === actif} scroll={false}>
          {o.label}{typeof o.compte === 'number' && o.compte > 0 ? <span className="compte">{o.compte}</span> : null}
        </Link>
      ))}
    </NavOnglets>
  );
}
