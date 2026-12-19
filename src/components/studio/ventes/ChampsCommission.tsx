'use client';
// La commission d'affilié d'une offre : celle du programme, ou la sienne.
import { useState } from 'react';
import { reprendre } from '@/components/reprendre';

export default function ChampsCommission({ commission, programme }: { commission: { type: string; value: number; recurring: boolean } | null; programme: string }) {
  const [type, setType] = useState(commission?.type ?? 'programme');
  return (
    <>
      <div className={type === 'programme' ? undefined : 'grille-2'}>
        <label className="champ"><span>Commission</span><select ref={reprendre(type, setType)} className="select" name="type" value={type} onChange={(e) => setType(e.target.value)}><option value="programme">Same as the program ({programme})</option><option value="percent">% of the payment</option><option value="fixed">Fixed amount</option></select></label>
        {type === 'programme' ? null : <label className="champ"><span>{type === 'percent' ? 'Percentage' : 'Amount, in the offer’s currency'}</span><input className="input" name="value" inputMode="decimal" required defaultValue={commission?.value ?? ''} placeholder={type === 'percent' ? '30' : '20'} /></label>}
      </div>
      {type === 'programme' ? null : <label className="case"><input type="checkbox" name="recurring" defaultChecked={commission?.recurring ?? true} /><span>Also on subscription renewals</span></label>}
    </>
  );
}
