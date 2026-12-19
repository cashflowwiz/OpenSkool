'use client';
// Les modules du studio, en onglets dans la barre du haut : l'onglet du module ouvert est marqué.
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { montrerActif } from '../montrer-actif';

export const MODULES = [
  { href: '/studio', label: 'Dashboard' },
  { href: '/studio/contacts', label: 'Contacts' },
  { href: '/studio/tunnels', label: 'Funnels' },
  { href: '/studio/offres', label: 'Offers' },
  { href: '/studio/ventes', label: 'Sales' },
  { href: '/studio/emails', label: 'Emails' },
  { href: '/studio/sms', label: 'SMS' },
  { href: '/studio/automatisations', label: 'Automations' },
  { href: '/studio/affilies', label: 'Affiliates' },
  { href: '/admin', label: 'Courses' },
  { href: '/studio/reglages', label: 'Settings' },
];

export default function StudioLiens() {
  const chemin = usePathname();
  const actif = (href: string) => (href === '/studio' ? chemin === '/studio' : chemin === href || chemin.startsWith(`${href}/`));
  const barre = useRef<HTMLElement>(null);
  useEffect(() => montrerActif(barre.current, '[aria-current="page"]'), [chemin]);
  return (
    <nav ref={barre} className="studio-liens" aria-label="Studio">
      {MODULES.map((m) => (
        <Link key={m.href} href={m.href} aria-current={actif(m.href) ? 'page' : undefined}>{m.label}</Link>
      ))}
    </nav>
  );
}
