'use client';
// Les champs d'un prix : ceux qui ne servent pas à la façon de payer choisie n'apparaissent pas.
import { useState } from 'react';

export interface PrixSaisi { label: string; type: string; amount_cents: number; currency: string; interval: string | null; interval_count: number; installments: number | null; trial_days: number; setup_fee_cents: number }
const decimal = (c: number) => (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));

export default function ChampsPrix({ devises, devise, prix, sansLabel }: { devises: string[]; devise: string; prix?: PrixSaisi; sansLabel?: boolean }) {
  const [type, setType] = useState(prix?.type ?? 'one_time');
  return (
    <>
      <div className="grille-2">
        <label className="champ"><span>Paid</span>
          <select className="select" name="type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="one_time">Once</option><option value="subscription">As a subscription</option><option value="payment_plan">In installments</option>
          </select></label>
        <div className="champ"><span>{type === 'one_time' ? 'Price' : 'Each payment'}</span>
          <div className="ligne" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <input className="input" name="amount" inputMode="decimal" required placeholder="49" aria-label="Amount" defaultValue={prix ? decimal(prix.amount_cents) : ''} />
            <select className="select" name="currency" aria-label="Currency" defaultValue={prix?.currency ?? devise} style={{ width: 92, flex: 'none' }}>{devises.map((d) => <option key={d}>{d}</option>)}</select>
          </div></div>
      </div>
      {type !== 'one_time' ? (
        <>
          <div className="grille-2">
            <div className="champ"><span>Every</span>
              <div className="ligne" style={{ gap: 8, flexWrap: 'nowrap' }}>
                <input className="input" name="interval_count" inputMode="numeric" aria-label="Number" defaultValue={prix?.interval_count ?? 1} style={{ width: 72, flex: 'none' }} />
                <select className="select" name="interval" aria-label="Unit" defaultValue={prix?.interval ?? 'month'}><option value="day">days</option><option value="week">weeks</option><option value="month">months</option><option value="year">year</option></select>
              </div></div>
            {type === 'payment_plan' ? <label className="champ"><span>Number of payments</span><input className="input" name="installments" inputMode="numeric" required defaultValue={prix?.installments ?? 3} /></label> : null}
          </div>
          <div className="grille-2">
            <label className="champ"><span>Free trial, in days <em>(optional)</em></span><input className="input" name="trial_days" inputMode="numeric" defaultValue={prix?.trial_days || ''} placeholder="0" /></label>
            <label className="champ"><span>Setup fee, paid today <em>(optional)</em></span><input className="input" name="setup_fee" inputMode="decimal" defaultValue={prix?.setup_fee_cents ? decimal(prix.setup_fee_cents) : ''} placeholder="0" /></label>
          </div>
        </>
      ) : null}
      {sansLabel ? null : <label className="champ"><span>Name shown to buyers <em>(optional)</em></span><input className="input" name="label" maxLength={80} placeholder="Monthly" defaultValue={prix?.label ?? ''} /></label>}
    </>
  );
}
