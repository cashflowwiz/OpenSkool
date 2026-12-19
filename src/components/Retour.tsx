// Le lien qui remonte d'une fiche à sa liste, en haut de page : le même partout dans l'administration.
import Link from 'next/link';
import { Gauche } from './icones';

export default function Retour({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="lien-retour"><Gauche size={15} />{children}</Link>;
}
