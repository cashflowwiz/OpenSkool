// Les jours et les heures où les SMS de marketing partent, pour un pays ou pour tous les autres.
import FormAdmin from '@/components/FormAdmin';
import { enregistrerHeures } from '@/app/studio/sms/actions';
import type { RegleHeures } from '@/lib/studio/sms/heures';
import Jours from './Jours';

export default function FormHeures({ pays, regle, feries, aChoisir }: { pays?: string; regle: RegleHeures; feries?: boolean; aChoisir?: [string, string][] }) {
  return (
    <FormAdmin action={enregistrerHeures}>
      {aChoisir ? <label className="champ"><span>Country</span><select className="select" name="pays" defaultValue="" required><option value="" disabled>Choose a country</option>{aChoisir.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        : <input type="hidden" name="pays" value={pays ?? 'general'} />}
      <div className="champ"><span>Days</span><Jours choisis={regle.jours} /></div>
      <div className="grille-2">
        <label className="champ"><span>From</span><input className="input" type="time" name="debut" defaultValue={regle.debut} required /></label>
        <label className="champ"><span>Until</span><input className="input" type="time" name="fin" defaultValue={regle.fin} required /></label>
      </div>
      {feries ? <label className="case"><input type="checkbox" name="feries" defaultChecked={regle.feries} /><span>Never on public holidays</span></label> : null}
    </FormAdmin>
  );
}
