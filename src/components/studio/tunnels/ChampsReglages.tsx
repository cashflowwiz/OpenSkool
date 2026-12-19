'use client';
// Les réglages qui s'ouvrent selon un choix : la suite d'une inscription, la durée de l'offre, les prix d'un bon de commande.
import { useState } from 'react';
import Link from 'next/link';
import { reprendre, reprendreCoche } from '@/components/reprendre';
import type { PrixAffiche, PrixEtape } from '@/lib/studio/tunnels/etapes';

type Choix = { id: string; nom: string };

export function ChampsSuite({ apres, adresse, message, suivante }: { apres: string; adresse: string; message: string; suivante: string | null }) {
  const [v, setV] = useState(apres);
  return (
    <>
      <label className="champ"><span>After sign-up</span>
        <select ref={reprendre(v, setV)} className="select" name="after_optin" value={v} onChange={(e) => setV(e.target.value)}>
          <option value="next">Open the next step{suivante ? ` (${suivante})` : ''}</option>
          <option value="url">Open an address</option>
          <option value="message">Show a message</option>
        </select>
      </label>
      {v === 'url' ? <label className="champ"><span>Address</span><input className="input" name="redirect_url" type="url" defaultValue={adresse} placeholder="https://example.com" required /></label> : null}
      {v === 'message' ? <label className="champ"><span>Message</span><textarea className="textarea" name="message" defaultValue={message} maxLength={1000} required /></label> : null}
    </>
  );
}

export function ChampsDelai({ actif, jours, etape, etapes }: { actif: boolean; jours: number; etape: string; etapes: Choix[] }) {
  const [v, setV] = useState(actif);
  return (
    <>
      <label className="case"><input ref={reprendreCoche(v, setV)} type="checkbox" name="deadline" checked={v} onChange={(e) => setV(e.target.checked)} /><span>Close the offer for each visitor after a set time</span></label>
      {v ? (
        <div className="grille-2">
          <label className="champ"><span>Days</span><input className="input" name="days" type="number" min={1} max={365} defaultValue={jours} required />
            <small>Counted from each visitor’s first visit.</small></label>
          <label className="champ"><span>Then open</span>
            <select className="select" name="redirect_step" defaultValue={etape} required>
              <option value="">Choose a step</option>
              {etapes.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
            </select>
            <small>The sales, checkout and free pages lead there. Sign-up and thank-you pages stay open.</small></label>
        </div>
      ) : null}
    </>
  );
}

export function ChampsPrix({ prix, choisis }: { prix: PrixAffiche[]; choisis: PrixEtape[] }) {
  const connus = new Set(prix.map((p) => p.id));
  const [main, setMain] = useState(choisis.filter((c) => c.role === 'main' && connus.has(c.price_id)).map((c) => c.price_id));
  const [bumps, setBumps] = useState(choisis.filter((c) => c.role === 'bump' && connus.has(c.price_id)).map((c, i) => ({ cle: i, id: c.price_id, titre: c.headline ?? '', texte: c.description ?? '' })));
  const nom = (id: string) => prix.find((p) => p.id === id)?.nom ?? '';
  const pris = new Set([...main, ...bumps.map((b) => b.id)]);
  const libres = prix.filter((p) => !pris.has(p.id));
  const bouger = <T,>(l: T[], i: number, j: number): T[] => { const r = [...l]; [r[i], r[j]] = [r[j], r[i]]; return r; };
  const fleches = (i: number, n: number, f: (j: number) => void, quoi: string) => (
    <span className="fleches">
      <button type="button" disabled={i === 0} onClick={() => f(i - 1)} aria-label={`Move ${quoi} up`}>↑</button>
      <button type="button" disabled={i === n - 1} onClick={() => f(i + 1)} aria-label={`Move ${quoi} down`}>↓</button>
    </span>
  );
  return (
    <>
      <div className="champ">
        <span>Prices</span>
        {main.map((id, i) => (
          <div key={id} className="tn-prix">
            <input type="hidden" name="main" value={id} />
            <span className="t">{nom(id)}</span>
            {main.length > 1 ? fleches(i, main.length, (j) => setMain(bouger(main, i, j)), nom(id)) : null}
            <button type="button" className="btn discret sm" onClick={() => setMain(main.filter((x) => x !== id))}>Remove</button>
          </div>
        ))}
        {libres.length && main.length < 10 ? (
          <select className="select" value="" aria-label="Add a price" onChange={(e) => e.target.value && setMain([...main, e.target.value])}>
            <option value="">{main.length ? 'Add another price' : 'Choose a price'}</option>
            {libres.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
          </select>
        ) : null}
        {main.length > 1 ? <small>The buyer picks one. The first is selected.</small> : null}
      </div>
      {main.length ? (
        <div className="champ">
          <span>Add-ons</span>
          <small>Offered as a checkbox on the order form, paid with the order.</small>
          {bumps.map((b, i) => (
            <div key={b.cle} className="tn-bump">
              <input type="hidden" name="bump" value={b.id} />
              <div className="tn-prix">
                <span className="t">{nom(b.id)}</span>
                {bumps.length > 1 ? fleches(i, bumps.length, (j) => setBumps(bouger(bumps, i, j)), nom(b.id)) : null}
                <button type="button" className="btn discret sm" onClick={() => setBumps(bumps.filter((x) => x.cle !== b.cle))}>Remove</button>
              </div>
              <input className="input" name="bump_headline" aria-label="Title" placeholder="Title: yes, add the workbook" maxLength={120} defaultValue={b.titre} />
              <textarea className="textarea" name="bump_description" aria-label="Description" placeholder="One or two sentences on what it adds" maxLength={600} defaultValue={b.texte} />
            </div>
          ))}
          {libres.length && bumps.length < 10 ? (
            <select className="select" value="" aria-label="Add an add-on" onChange={(e) => e.target.value && setBumps([...bumps, { cle: Date.now(), id: e.target.value, titre: '', texte: '' }])}>
              <option value="">Choose an add-on</option>
              {libres.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function SansOffre() {
  return <div className="carte vide"><b>No offer to sell yet</b>Create an offer and its price, then come back here.<div style={{ marginTop: 16 }}><Link href="/studio/offres" className="btn primaire">Create an offer</Link></div></div>;
}
