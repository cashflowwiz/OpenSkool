'use client';
// Les champs d'un coupon : la devise n'apparaît que pour un montant, les offres que si le code ne vaut pas pour toutes.
import { useState } from 'react';

export interface CouponSaisi { id: string; code: string; name: string; kind: string; value: number; currency: string | null; offer_ids: string[]; recurring: boolean; max_uses: number | null; jour: string | null }

export default function ChampsCoupon({ devises, devise, offres, coupon }: { devises: string[]; devise: string; offres: { id: string; name: string }[]; coupon?: CouponSaisi }) {
  const [kind, setKind] = useState(coupon?.kind ?? 'percent');
  const [toutes, setToutes] = useState((coupon?.offer_ids.length ?? 0) === 0);
  const valeur = coupon ? (coupon.kind === 'fixed' ? (coupon.value % 100 === 0 ? coupon.value / 100 : (coupon.value / 100).toFixed(2)) : coupon.value) : '';
  return (
    <>
      {coupon ? <input type="hidden" name="coupon" value={coupon.id} /> : <label className="champ"><span>Code</span><input className="input" name="code" required maxLength={40} placeholder="LAUNCH20" autoCapitalize="characters" spellCheck={false} /></label>}
      <div className="grille-2">
        <label className="champ"><span>Takes off</span><select className="select" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="percent">A percentage</option><option value="fixed">An amount</option></select></label>
        <div className="champ"><span>{kind === 'percent' ? 'Percentage' : 'Amount'}</span>
          <div className="ligne" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <input className="input" name="value" inputMode="decimal" required placeholder="20" aria-label="Value" defaultValue={valeur} />
            {kind === 'fixed' ? <select className="select" name="currency" aria-label="Currency" defaultValue={coupon?.currency ?? devise} style={{ width: 92, flex: 'none' }}>{devises.map((d) => <option key={d}>{d}</option>)}</select> : null}
          </div></div>
      </div>
      <label className="champ"><span>On subscriptions and installments</span><select className="select" name="recurring" defaultValue={coupon?.recurring ? 'every' : 'first'}><option value="first">Only the first payment</option><option value="every">Every payment</option></select></label>
      <div className="champ"><span>Works for</span>
        <select className="select" name="toutes" aria-label="Works for" value={toutes ? 'oui' : 'non'} onChange={(e) => setToutes(e.target.value === 'oui')}><option value="oui">All offers</option><option value="non">Some offers</option></select>
        {toutes ? null : <div className="va-cases" style={{ marginTop: 8 }}>{offres.map((o) => <label key={o.id} className="case"><input type="checkbox" name="offers" value={o.id} defaultChecked={coupon?.offer_ids.includes(o.id)} /><span>{o.name}</span></label>)}</div>}
      </div>
      <div className="grille-2">
        <label className="champ"><span>Number of uses <em>(optional)</em></span><input className="input" name="max_uses" inputMode="numeric" placeholder="No limit" defaultValue={coupon?.max_uses ?? ''} /></label>
        <label className="champ"><span>Last day <em>(optional)</em></span><input className="input" name="expires" type="date" defaultValue={coupon?.jour ?? ''} /></label>
      </div>
    </>
  );
}
