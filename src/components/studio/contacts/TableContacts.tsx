'use client';
// La liste des contacts, avec la sélection et les gestes en lot (ajouter ou retirer un tag, supprimer).
import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { enLot } from '@/app/studio/contacts/actions';
import { garderSaisie } from '@/components/garderSaisie';
import { reprendreCoche } from '@/components/reprendre';

export interface LigneContact { id: string; nom: string; sous: string | null; initiales: string; telephone: string | null; tags: string[]; etat: [string, string] | null; ajoute: string }

export default function TableContacts({ lignes, tags }: { lignes: LigneContact[]; tags: string[] }) {
  const [choisis, setChoisis] = useState<Set<string>>(new Set());
  const [suppression, setSuppression] = useState(false);
  const [etat, agir, enCours] = useActionState(enLot, {});
  useEffect(() => { if (etat.ok) { setChoisis(new Set()); setSuppression(false); } }, [etat]);
  const tous = lignes.length > 0 && lignes.every((l) => choisis.has(l.id));
  const basculer = (id: string) => setChoisis((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const toutChoisir = () => setChoisis(tous ? new Set() : new Set(lignes.map((l) => l.id)));
  return (
    <form action={agir} onSubmit={garderSaisie(agir)}>
      {etat.ok && choisis.size === 0 ? <p className="message ok" role="status" style={{ marginBottom: 14 }}>{etat.ok}</p> : null}
      {choisis.size > 0 ? (
        <div className="carte lot">
          <b className="small">{choisis.size} selected</b>
          {suppression ? (
            <>
              <span className="small muted">Delete {choisis.size > 1 ? 'these contacts' : 'this contact'} and their history for good?</span>
              <button type="button" className="btn sm" onClick={() => setSuppression(false)}>Cancel</button>
              <button type="submit" name="geste" value="supprimer" className="btn danger sm" disabled={enCours}>Delete</button>
            </>
          ) : (
            <>
              <input className="input" name="tag" list="tags-connus" placeholder="Tag" aria-label="Tag" maxLength={60} />
              <datalist id="tags-connus">{tags.map((t) => <option key={t} value={t} />)}</datalist>
              <button type="submit" name="geste" value="ajouter" className="btn sm" disabled={enCours}>Add tag</button>
              <button type="submit" name="geste" value="retirer" className="btn sm" disabled={enCours}>Remove tag</button>
              <button type="button" className="btn discret sm" onClick={() => setSuppression(true)}>Delete</button>
            </>
          )}
          {etat.erreur ? <span className="small lot-erreur" role="alert">{etat.erreur}</span> : null}
        </div>
      ) : null}
      <div className="carte tableau-boite">
        <table className="tableau table-contacts">
          <thead>
            <tr>
              <th className="coche-col"><input ref={reprendreCoche(tous, toutChoisir)} type="checkbox" aria-label="Select all" checked={tous} onChange={toutChoisir} /></th>
              <th>Contact</th><th>Tags</th><th>Phone</th><th className="nombre">Added</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.id}>
                <td className="coche-col"><input ref={reprendreCoche(choisis.has(l.id), () => basculer(l.id))} type="checkbox" name="c" value={l.id} aria-label={`Select ${l.nom}`} checked={choisis.has(l.id)} onChange={() => basculer(l.id)} /></td>
                <td>
                  <div className="qui">
                    <span className="avatar" aria-hidden="true">{l.initiales}</span>
                    <Link href={`/studio/contacts/${l.id}`}><b>{l.nom}</b>{l.sous ? <small>{l.sous}</small> : null}</Link>
                    {l.etat ? <span className={`badge ${l.etat[1]}`}>{l.etat[0]}</span> : null}
                  </div>
                </td>
                <td><div className="puces">{l.tags.slice(0, 3).map((t) => <span key={t} className="badge">{t}</span>)}{l.tags.length > 3 ? <span className="small faint">+{l.tags.length - 3}</span> : null}</div></td>
                <td className="small tnum">{l.telephone ?? <span className="faint">—</span>}</td>
                <td className="nombre small">{l.ajoute}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </form>
  );
}
