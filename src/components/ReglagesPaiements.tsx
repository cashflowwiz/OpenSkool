// Les moyens de paiement : pour chacun, l'adresse des événements à copier chez lui, ce qui est déjà posé, et ses
// secrets à coller. Partagé par l'installation et l'onglet Paiements de l'admin.
import { FOURNISSEURS, adresseWebhook } from '@/lib/paiements';
import { dernierEvenement } from '@/lib/paiements/commandes';
import { reglagePose } from '@/lib/reglages';
import { ilYa } from '@/lib/format';
import FormAdmin from './FormAdmin';
import Copier from './Copier';
import { enregistrerFournisseur } from '@/app/admin/actions';

export default async function ReglagesPaiements({ seul }: { seul?: string }) {
  const liste = FOURNISSEURS.filter((f) => !seul || f.id === seul);
  const etats = await Promise.all(liste.map(async (f) => ({
    poses: await Promise.all(f.reglages.map((r) => reglagePose(r.nom))),
    dernier: await dernierEvenement(f.id),
  })));
  return (
    <>
      {liste.map((f, k) => {
        const { poses, dernier } = etats[k];
        const pret = poses.every(Boolean);
        return (
          <div key={f.id} className="carte pad">
            <div className="ligne" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{f.nom}</b>
              <div className="ligne" style={{ gap: 6 }}>
                <span className={`badge ${pret ? 'vert' : 'orange'}`}>{pret ? 'Branché' : 'À brancher'}</span>
                {dernier ? <span className="badge">Dernier événement {ilYa(dernier.quand)}</span> : null}
                {dernier && !dernier.relie && dernier.produit ? <span className="badge orange">Produit inconnu : {dernier.produit}</span> : null}
              </div>
            </div>
            <p className="muted small" style={{ marginBottom: 8 }}>Adresse des événements ({f.ou}) :</p>
            <Copier valeur={adresseWebhook(f.id)} />
            <p className="faint small" style={{ margin: '8px 0 16px' }}>Événements : {f.evenements.join(', ')}</p>
            <FormAdmin action={enregistrerFournisseur} bouton="Enregistrer">
              <input type="hidden" name="fournisseur" value={f.id} />
              {f.reglages.map((r, i) => (
                <label key={r.nom} className="champ">
                  <span>{r.label}</span>
                  <input className="input" name={r.nom} type="password" autoComplete="off" spellCheck={false}
                    placeholder={poses[i] ? 'Déjà enregistré : collez-en un autre pour le remplacer' : r.exemple} />
                </label>
              ))}
            </FormAdmin>
          </div>
        );
      })}
    </>
  );
}
