// La messagerie privée, à la manière du chat de Skool : les conversations à gauche, la conversation ouverte à droite.
// Sur téléphone, l'une ou l'autre.
import Link from 'next/link';
import type { Utilisateur } from '@/lib/auth';
import { conversations, fil, type Correspondant } from '@/lib/messages';
import { niveauxDe } from '@/lib/points';
import { estAdmin } from '@/lib/config';
import { ilYa, dateHeure } from '@/lib/format';
import Avatar from './Avatar';
import { FinDuFil, FormMessage, Relecture } from './Discussion';

const nomDe = (c: { name: string | null; prenom: string | null }) => c.name || c.prenom || 'Membre';

export default async function Messagerie({ u, avec }: { u: Utilisateur; avec: Correspondant | null }) {
  const [liste, messages] = await Promise.all([conversations(u.id), avec ? fil(u.id, avec.id) : Promise.resolve([])]);
  const niveaux = await niveauxDe([...liste.map((c) => c.id), ...(avec ? [avec.id] : [])]);
  const dernier = messages.at(-1);

  return (
    <div className={`dm${avec ? ' dm-ouverte' : ''}`}>
      <Relecture />
      <aside className="carte dm-liste" aria-label="Conversations">
        <h1 className="dm-titre">Messages</h1>
        {liste.length === 0 ? (
          <p className="small muted dm-vide">Aucune conversation. Pour écrire à un membre, ouvrez son profil depuis la Communauté.</p>
        ) : liste.map((c) => (
          <Link key={c.conversation} href={`/messages/${c.id}`} className={`dm-ligne${c.non_lus ? ' non-lu' : ''}`} aria-current={avec?.id === c.id ? 'page' : undefined}>
            <Avatar id={c.id} name={nomDe(c)} email={c.email} photo_maj={c.photo_maj} admin={estAdmin(c.email)} niveau={niveaux.get(c.id)} />
            <span className="dm-ligne-t">
              <b>{nomDe(c)}</b>
              <span className="small faint dm-apercu">{c.dernier_de_moi ? 'Vous : ' : ''}{c.dernier}</span>
            </span>
            <span className="dm-ligne-d">
              <span className="small faint">{ilYa(c.dernier_at)}</span>
              {c.non_lus ? <span className="dm-compte">{c.non_lus > 9 ? '9+' : c.non_lus}</span> : null}
            </span>
          </Link>
        ))}
      </aside>

      <section className="carte dm-fil" aria-label={avec ? `Conversation avec ${nomDe(avec)}` : 'Conversation'}>
        {avec ? (
          <>
            <header className="dm-tete">
              <Link href="/messages" className="dm-retour small muted">←</Link>
              <Link href={`/membres/${avec.id}`} className="dm-tete-nom">
                <Avatar id={avec.id} name={nomDe(avec)} email={avec.email} photo_maj={avec.photo_maj} admin={estAdmin(avec.email)} niveau={niveaux.get(avec.id)} />
                <b>{nomDe(avec)}</b>
              </Link>
            </header>
            <div className="dm-messages">
              {messages.length === 0 ? <p className="small muted dm-vide">Écrivez le premier message à {nomDe(avec)}.</p> : null}
              {messages.map((m, i) => {
                const moi = m.user_id === u.id;
                const suite = i > 0 && messages[i - 1].user_id === m.user_id && new Date(m.created_at).getTime() - new Date(messages[i - 1].created_at).getTime() < 5 * 60e3;
                return (
                  <div key={m.id} className={`dm-msg${moi ? ' moi' : ''}${suite ? ' suite' : ''}`}>
                    <p>{m.corps}</p>
                    {!suite ? <span className="small faint">{dateHeure(m.created_at)}</span> : null}
                  </div>
                );
              })}
              <FinDuFil cle={dernier?.id ?? ''} />
            </div>
            {u.prenom ? <FormMessage a={avec.id} prenom={avec.prenom || nomDe(avec)} />
              : <Link href="/compte" className="dm-form small muted">Ajoutez votre prénom dans votre profil pour écrire.</Link>}
          </>
        ) : (
          <p className="small muted dm-vide dm-choisir">Choisissez une conversation.</p>
        )}
      </section>
    </div>
  );
}
