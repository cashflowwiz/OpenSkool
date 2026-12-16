// La barre du haut de l'espace membre.
import Link from 'next/link';
import type { Utilisateur } from '@/lib/auth';
import { dernieres, nonLues } from '@/lib/notifications';
import { nonLus as messagesNonLus } from '@/lib/messages';
import { Bulle } from './icones';
import { ilYa } from '@/lib/format';
import MenuNotifs from './MenuNotifs';
import Logo from './Logo';
import Avatar from './Avatar';
import BoutonTheme from './BoutonTheme';
import { basculerVueClient } from '@/app/actions';

export default async function Nav({ u, actif }: { u: Utilisateur; actif?: 'formations' | 'communaute' | 'classement' | 'messages' | 'notifications' | 'compte' | 'admin' }) {
  const [n, notifs, m] = await Promise.all([nonLues(u.id), dernieres(u.id), messagesNonLus(u.id)]);
  return (
    <header className="nav">
      <div className="nav-in">
        <Logo href="/accueil" />
        <nav className="nav-liens">
          <Link href="/accueil" aria-current={actif === 'formations' ? 'page' : undefined}>Formations</Link>
          <Link href="/communaute" aria-current={actif === 'communaute' ? 'page' : undefined}>Communauté</Link>
          <Link href="/classement" aria-current={actif === 'classement' ? 'page' : undefined}>Classement</Link>
          {u.admin ? <Link href="/admin" aria-current={actif === 'admin' ? 'page' : undefined}>Admin</Link> : null}
        </nav>
        <div className="nav-droite">
          {u.vraiAdmin ? (
            <form action={basculerVueClient}>
              <input type="hidden" name="allumer" value={u.vueClient ? '0' : '1'} />
              <button type="submit" className="vue-client" role="switch" aria-checked={u.vueClient} title="Voir l'espace comme un client">
                <span className="interrupteur" aria-hidden="true"><i /></span><span className="vue-client-txt">Vue client</span>
              </button>
            </form>
          ) : null}
          <BoutonTheme />
          <Link href="/messages" className="cloche" aria-current={actif === 'messages' ? 'page' : undefined}
            aria-label={m ? `Messages, ${m} non lus` : 'Messages'}>
            <Bulle size={19} />
            {m > 0 ? <span className="pastille">{m > 9 ? '9+' : m}</span> : null}
          </Link>
          <MenuNotifs n={n} notifs={notifs.map((x) => ({ id: x.id, title: x.title, body: x.body, quand: ilYa(x.created_at), lue: Boolean(x.read_at) }))} />
          <Link href="/compte" aria-label="Mon compte" className="nav-avatar"><Avatar id={u.id} name={u.name} email={u.email} photo_maj={u.photo_maj} admin={u.admin} /></Link>
        </div>
      </div>
    </header>
  );
}
