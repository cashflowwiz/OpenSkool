import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { contactParEmail } from '@/lib/studio/contacts';
import { champsPersonnalises } from '@/lib/studio/contacts-outils/champs';
import { etapesDe, lireSequence } from '@/lib/studio/messages/sequences';
import { mentionDuSite } from '@/lib/studio/sms/reglages';
import Confirmer from '@/components/Confirmer';
import FormTravail from '@/components/studio/messages/FormTravail';
import Jours from '@/components/studio/messages/Jours';
import Redaction from '@/components/studio/messages/Redaction';
import RedactionSms from '@/components/studio/messages/RedactionSms';
import SansAdresse from '@/components/studio/messages/SansAdresse';
import { enregistrerEtape, supprimerEtape } from '../../../actions';
import '../../../../contacts/contacts.css';
import '@/components/studio/messages/messages.css';
import Retour from '@/components/Retour';

export const metadata = { title: 'Sequence step' };

export default async function PageEtape({ params }: { params: Promise<{ id: string; etape: string }> }) {
  const u = await exigerAdmin();
  const p = await params;
  const s = await lireSequence(p.id);
  const etapes = s ? await etapesDe(s.id) : [];
  const i = etapes.findIndex((x) => x.id === p.etape), e = etapes[i];
  if (!s || !e) notFound();
  const [champs, moi, mention] = await Promise.all([champsPersonnalises(), e.channel === 'sms' ? contactParEmail(u.email) : null, mentionDuSite()]);
  const variables = champs.map((c) => ({ key: c.key, label: c.label }));
  const m = e.delay_minutes, unite = m % 1440 === 0 && m > 0 ? 'days' : m % 60 === 0 && m > 0 ? 'hours' : m > 0 ? 'minutes' : 'days';
  const n = m / { days: 1440, hours: 60, minutes: 1 }[unite];
  return (
    <div className="page-msg">
      <Retour href={`/studio/emails/sequences/${s.id}`}>{s.name}</Retour>
      <div className="tete-msg">
        <h1 className="titre-page">{e.channel === 'sms' ? 'Text' : 'Email'} {i + 1}</h1>
        <span className={`badge ${e.active ? 'vert' : ''}`}>{e.active ? 'On' : 'Off'}</span>
        <Confirmer action={supprimerEtape} champs={{ id: e.id }} question="Delete this step?" classe="btn discret sm" />
      </div>
      {e.channel === 'email' ? <SansAdresse /> : null}
      <div className="carte pad">
        <FormTravail action={enregistrerEtape} pied={<>
          {e.channel === 'sms' ? <span className="essai-sms"><input className="input" name="tel" type="tel" aria-label="Your phone number" placeholder="Your phone number" defaultValue={moi?.phone ?? ''} maxLength={40} /><button className="btn" name="geste" value="essai">Text me a test</button></span>
            : <button className="btn" name="geste" value="essai">Send me a test</button>}
          <button className={e.active ? 'btn primaire' : 'btn'} name="geste" value="enregistrer">Save</button>
          {e.active ? null : <button className="btn primaire" name="geste" value="allumer">Save and turn on</button>}
        </>}>
          <input type="hidden" name="id" value={e.id} />
          <div className="champ">
            <span>Send it</span>
            <div className="delai">
              <input className="input" name="delai" type="number" min={0} max={527040} step={1} defaultValue={n} aria-label="Delay" required />
              <select className="select" name="unite" defaultValue={unite} aria-label="Unit"><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select>
              <span>{i === 0 ? 'after someone joins' : 'after the previous message'}</span>
            </div>
          </div>
          <div className="grille-2">
            <label className="champ"><span>At this time <em>(optional)</em></span><input className="input" name="heure" type="time" defaultValue={e.send_time ?? ''} /><small>{fuseau().split('/').pop()!.replace(/_/g, ' ')} time</small></label>
            <div className="champ"><span>On these days</span><Jours choisis={e.days} /></div>
          </div>
          {e.channel === 'sms' ? <RedactionSms body={e.body_md} champs={variables} mention={mention} /> : <Redaction subject={e.subject} preview={e.preview} body={e.body_md} champs={variables} />}
        </FormTravail>
      </div>
    </div>
  );
}
