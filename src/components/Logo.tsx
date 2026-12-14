// Le logo de la marque : l'image déposée dans l'admin, à défaut un carré de la couleur d'accent, puis le nom.
import Link from 'next/link';
import { marque } from '@/lib/marque';

export default async function Logo({ href }: { href?: string }) {
  const m = await marque();
  const contenu = (
    <>
      {m.logo ? <img className="logo-img" src={`/api/marque/logo?v=${m.logo}`} alt="" /> : <i />}
      <span>{m.nom}</span>
    </>
  );
  return href ? <Link href={href} className="logo">{contenu}</Link> : <span className="logo">{contenu}</span>;
}
