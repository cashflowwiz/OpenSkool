// La barre du haut du studio : la marque, les modules, le passage à l'espace membre.
import Link from 'next/link';
import Logo from '../Logo';
import BoutonTheme from '../BoutonTheme';
import StudioLiens from './StudioLiens';

export default function StudioNav() {
  return (
    <header className="nav studio-nav">
      <div className="nav-in studio-nav-in">
        <Logo href="/studio" />
        <StudioLiens />
        <div className="nav-droite">
          <BoutonTheme />
          <Link href="/accueil" className="btn studio-espace">Members area</Link>
        </div>
      </div>
    </header>
  );
}
