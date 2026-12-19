// La barre du haut de l'espace membre.
import Link from 'next/link';
import type { Utilisateur } from '@/lib/auth';
import { dernieres, nonLues } from '@/lib/notifications';
import { nonLus as messagesNonLus } from '@/lib/messages';
import { Bulle } from './icones';
import { ilYa } from '@/lib/format';
import MenuNotifs from './MenuNotifs';
import Logo from './Logo';
import NavLiens from './NavLiens';
import Avatar from './Avatar';
import BoutonTheme from './BoutonTheme';
import { basculerVueClient } from '@/app/actions';
import { studioOuvert } from '@/lib/outils';

export default async function Nav({ u, actif }: { u: Utilisateur; actif?: 'formations' | 'communaute' | 'classement' | 'messages' | 'notifications' | 'compte' | 'admin' }) {
  const [n, notifs, m, studio] = await Promise.all([nonLues(u.id), dernieres(u.id), messagesNonLus(u.id), u.admin && studioOuvert()]);
  return (
    <header className="nav">
      <div className="nav-in">
        <Logo href="/accueil" />
        <NavLiens actif={actif}>
          <Link href="/accueil" aria-current={actif === 'formations' ? 'page' : undefined}>Courses</Link>
          <Link href="/communaute" aria-current={actif === 'communaute' ? 'page' : undefined}>Community</Link>
          <Link href="/classement" aria-current={actif === 'classement' ? 'page' : undefined}>Leaderboard</Link>
          {!u.admin ? null : studio ? <Link href="/studio">Studio</Link> : <Link href="/admin" aria-current={actif === 'admin' ? 'page' : undefined}>Admin</Link>}
        </NavLiens>
        <div className="nav-droite">
          {u.vraiAdmin ? (
            <form action={basculerVueClient}>
              <input type="hidden" name="allumer" value={u.vueClient ? '0' : '1'} />
              <button type="submit" className="vue-client" role="switch" aria-checked={u.vueClient} title="See the space as a member does">
                <span className="interrupteur" aria-hidden="true"><i /></span><span className="vue-client-txt">Member view</span>
              </button>
            </form>
          ) : null}
          <BoutonTheme />
          <Link href="/messages" className="cloche" aria-current={actif === 'messages' ? 'page' : undefined}
            aria-label={m ? `Messages, ${m} unread` : 'Messages'}>
            <Bulle size={19} />
            {m > 0 ? <span className="pastille">{m > 9 ? '9+' : m}</span> : null}
          </Link>
          <MenuNotifs n={n} notifs={notifs.map((x) => ({ id: x.id, title: x.title, body: x.body, quand: ilYa(x.created_at), lue: Boolean(x.read_at) }))} />
          <Link href="/compte" aria-label="My account" className="nav-avatar"><Avatar id={u.id} name={u.name} email={u.email} photo_maj={u.photo_maj} admin={u.admin} /></Link>
        </div>
      </div>
    </header>
  );
}
