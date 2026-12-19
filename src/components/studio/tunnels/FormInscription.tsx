'use client';
// Le formulaire d'inscription d'une page de tunnel. Il marche aussi sans JavaScript (action serveur) ; avec, une erreur
// n'efface rien de ce qui a été écrit. La case des SMS n'est jamais cochée d'avance et reste facultative.
import { startTransition, useActionState, type FormEvent } from 'react';
import { inscription, type EtatInscription } from '@/app/f/actions';
import type { BlocInscription, Variables } from '@/lib/studio/tunnels/pages';
import type { Champ } from '@/lib/studio/contacts-outils/champs';
import { PAYS } from '@/lib/studio/tunnels/pays';

const AUTO: Record<string, string> = { email: 'email', first_name: 'given-name', last_name: 'family-name', phone: 'tel-national' };

export default function FormInscription({ bloc, titre, bouton, etapeId, champs, variables, apercu }: {
  bloc: BlocInscription; titre: string; bouton: string; etapeId: string; champs: Champ[]; variables: Variables; apercu: boolean;
}) {
  const [etat, agir, attend] = useActionState(inscription, {} as EtatInscription);
  const envoyer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (apercu || attend) return;
    const f = new FormData(e.currentTarget);
    startTransition(() => agir(f));
  };
  if (etat.message) return <div className={`tp-inscription${bloc.look === 'card' ? ' tp-carte' : ''}`} role="status"><p className="tp-merci">{etat.message}</p></div>;
  const telephone = bloc.fields.some((c) => c.name === 'phone');
  return (
    <form className={`tp-inscription${bloc.look === 'card' ? ' tp-carte' : ''}`} action={apercu ? undefined : agir} onSubmit={envoyer}>
      {titre ? <h3>{titre}</h3> : null}
      <input type="hidden" name="etape" value={etapeId} />
      <input type="hidden" name="bloc" value={bloc.id} />
      <input type="hidden" name="note_montree" value={bloc.note} />
      {bloc.fields.map((c) => <ChampForm key={c.name} c={c} champs={champs} defaut={variables} apercu={apercu} />)}
      <div className="tp-piege" aria-hidden="true"><label>Leave this empty<input name="confirm_details" tabIndex={-1} autoComplete="off" /></label></div>
      {telephone && bloc.sms_text ? (
        <label className="tp-accord">
          <input type="checkbox" name="sms_ok" />
          <span>{bloc.sms_text}</span>
          <input type="hidden" name="sms_montre" value={bloc.sms_text} />
        </label>
      ) : null}
      {etat.erreur ? <p className="tp-erreur" role="alert">{etat.erreur}</p> : null}
      <button type="submit" className="tp-btn grand plein" disabled={attend}>{bouton}</button>
      {bloc.note ? <small className="tp-mention">{bloc.note}</small> : null}
    </form>
  );
}

function ChampForm({ c, champs, defaut, apercu }: { c: BlocInscription['fields'][number]; champs: Champ[]; defaut: Variables; apercu: boolean }) {
  const perso = c.name.startsWith('custom:') ? champs.find((x) => x.key === c.name.slice(7)) : null;
  if (c.name.startsWith('custom:') && !perso) return apercu ? <p className="tp-vide">This field was removed from your settings.</p> : null;
  const nom = `f_${c.name}`;
  const label = c.label || perso?.label || 'Field';
  const requis = c.required;
  const tete = <span>{label}{requis ? null : <em>Optional</em>}</span>;
  if (perso?.type === 'checkbox') return <label className="tp-accord"><input type="checkbox" name={nom} required={requis} /><span>{label}</span></label>;
  if (perso?.type === 'select') {
    return <label className="tp-champ">{tete}<select name={nom} required={requis} defaultValue=""><option value="">Choose</option>{perso.options.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>;
  }
  if (c.name === 'phone') {
    return (
      <div className="tp-champ">
        {tete}
        <div className="tp-tel">
          <select name="f_phone_country" aria-label="Country" defaultValue={c.country} autoComplete="tel-country-code">
            <option value="">Country</option>
            {PAYS.map((p) => <option key={p.code} value={p.code}>{p.nom} (+{p.indicatif})</option>)}
          </select>
          <input name={nom} type="tel" inputMode="tel" autoComplete={AUTO.phone} aria-label={label} required={requis} maxLength={30} />
        </div>
      </div>
    );
  }
  const type = c.name === 'email' ? 'email' : perso?.type === 'number' ? 'text' : perso?.type === 'date' ? 'date' : 'text';
  return (
    <label className="tp-champ">
      {tete}
      <input name={nom} type={type} inputMode={perso?.type === 'number' ? 'decimal' : undefined} autoComplete={AUTO[c.name] ?? 'off'} required={requis} maxLength={c.name === 'email' ? 254 : 500}
        defaultValue={perso ? '' : defaut[c.name] ?? ''} />
    </label>
  );
}
