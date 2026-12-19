// La boîte de réception des SMS : les conversations à gauche, celle qui est ouverte à droite. Sur téléphone, l'une ou l'autre.
import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { dateHeure, ilYa } from '@/lib/format';
import { contactParId, nomComplet } from '@/lib/studio/contacts';
import { estUuid } from '@/lib/studio/messages/liens';
import { filsSms, messagesDuFil, type MessageFil } from '@/lib/studio/sms/fils';
import { FinDuFil, Relecture } from '@/components/Discussion';
import Reponse, { MarquerLu } from './Reponse';

const BASE = '/studio/sms?onglet=inbox';
const etatDe = (m: MessageFil): string => {
  if (!m.de_nous) return dateHeure(m.at);
  if (m.status === 'failed') return `Not delivered. ${m.error ?? ''}`.trim();
  if (m.status === 'queued') return m.hold_until ? `Waits until ${dateHeure(m.hold_until)}` : 'Sending…';
  return `${dateHeure(m.at)}${m.status === 'delivered' ? ', delivered' : ''}`;
};

export default async function BoiteSms({ ouvert }: { ouvert?: string }) {
  const liste = await filsSms();
  const c = estUuid(ouvert) ? await contactParId(ouvert) : null;
  const messages = c ? await messagesDuFil(c.id) : [];
  if (!liste.length && !c) return <><Relecture secondes={15} /><div className="carte vide"><b>No messages yet</b>Replies to your texts land here. <Link className="lien" href="/studio/sms?onglet=settings&r=replies">Connect your Twilio number</Link></div></>;
  const nonLus = c ? liste.find((f) => f.id === c.id)?.non_lus ?? 0 : 0;
  return (
    <div className={`dm sms-boite${c ? ' dm-ouverte' : ''}`}>
      <Relecture secondes={8} />
      <aside className="carte dm-liste" aria-label="Conversations">
        {liste.map((f) => (
          <Link key={f.id} href={`${BASE}&c=${f.id}`} className={`dm-ligne${f.non_lus ? ' non-lu' : ''}`} aria-current={c?.id === f.id ? 'page' : undefined}>
            <span className="dm-ligne-t"><b>{nomComplet(f)}</b><span className="small faint dm-apercu">{f.de_nous ? 'You: ' : ''}{f.dernier}</span></span>
            <span className="dm-ligne-d"><span className="small faint">{ilYa(f.quand)}</span>{f.non_lus ? <span className="dm-compte">{f.non_lus > 9 ? '9+' : f.non_lus}</span> : null}</span>
          </Link>
        ))}
      </aside>
      <section className="carte dm-fil" aria-label={c ? `Conversation with ${nomComplet(c)}` : 'Conversation'}>
        {c ? (
          <>
            {nonLus ? <MarquerLu contact={c.id} cle={messages.at(-1)?.id ?? ''} /> : null}
            <header className="dm-tete">
              <span className="dm-tete-nom"><Link href={BASE} className="dm-retour muted" aria-label="Back to conversations">←</Link><b>{nomComplet(c)}</b>{c.phone && c.phone !== nomComplet(c) ? <span className="small faint tel-non">{c.phone}</span> : null}</span>
              <Link href={`/studio/contacts/${c.id}`} className="btn sm">Open contact</Link>
            </header>
            <div className="dm-messages">
              {messages.map((m) => <div key={m.id} className={`dm-msg${m.de_nous ? ' moi' : ''}`}><p>{m.body}</p><span className="small faint">{etatDe(m)}</span></div>)}
              <FinDuFil cle={messages.at(-1)?.id ?? ''} />
            </div>
            {c.sms_status === 'opted_out' ? <p className="sms-clos">This person stopped your texts. They can text START to get them again.</p>
              : c.phone ? <Reponse key={c.id} contact={c.id} cle={randomUUID()} nom={c.first_name || c.phone} /> : <p className="sms-clos">This contact has no phone number.</p>}
          </>
        ) : <p className="small muted dm-vide dm-choisir">Pick a conversation.</p>}
      </section>
    </div>
  );
}
