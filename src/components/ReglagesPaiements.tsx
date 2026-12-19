// Les moyens de paiement : pour chacun, l'adresse des événements à copier chez lui, ce qui est déjà posé, et ses
// secrets à coller. Partagé par l'installation et l'onglet Paiements de l'admin.
import { FOURNISSEURS, adresseWebhook } from '@/lib/paiements';
import { dernierEvenement } from '@/lib/paiements/commandes';
import { reglagePose } from '@/lib/reglages';
import { studioOuvert } from '@/lib/outils';
import { ilYa } from '@/lib/format';
import FormAdmin from './FormAdmin';
import Copier from './Copier';
import { enregistrerFournisseur } from '@/app/admin/actions';

/** `ventes` : les réglages des tunnels, où la clé d'API est nécessaire pour encaisser. Quand le site n'ouvre que l'espace
 *  membre, ce qui ne sert qu'aux tunnels ne s'affiche pas. */
export default async function ReglagesPaiements({ seul, ventes }: { seul?: string; ventes?: boolean }) {
  const studio = await studioOuvert();
  const liste = FOURNISSEURS.filter((f) => !seul || f.id === seul).map((f) => (studio
    ? { ...f, evenements: [...f.evenements, ...f.evenementsVentes] }
    : { ...f, permissions: undefined, reglages: f.reglages.filter((r) => !r.ventes) }));
  const etats = await Promise.all(liste.map(async (f) => ({
    poses: await Promise.all(f.reglages.map((r) => reglagePose(r.nom))),
    dernier: await dernierEvenement(f.id),
  })));
  return (
    <>
      {liste.map((f, k) => {
        const { poses, dernier } = etats[k];
        const pret = f.reglages.every((r, i) => poses[i] || (r.ventes && !ventes));
        return (
          <div key={f.id} className="carte pad">
            <div className="ligne" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{f.nom}</b>
              <div className="ligne" style={{ gap: 6 }}>
                <span className={`badge ${pret ? 'vert' : 'orange'}`}>{pret ? 'Connected' : 'Not connected'}</span>
                {dernier ? <span className="badge">Last event {ilYa(dernier.quand)}</span> : null}
                {dernier && !dernier.relie && dernier.produit ? <span className="badge orange">Unknown product: {dernier.produit}</span> : null}
              </div>
            </div>
            <p className="muted small" style={{ marginBottom: 8 }}>Webhook URL ({f.ou}):</p>
            <Copier valeur={adresseWebhook(f.id)} />
            <p className="faint small" style={{ margin: '8px 0 16px', overflowWrap: 'anywhere' }}>Events: {f.evenements.join(', ')}</p>
            {f.permissions ? <p className="faint small" style={{ margin: '-8px 0 16px', overflowWrap: 'anywhere' }}>API key permissions: {f.permissions.join(', ')}</p> : null}
            <FormAdmin action={enregistrerFournisseur} bouton="Save">
              <input type="hidden" name="fournisseur" value={f.id} />
              {f.reglages.map((r, i) => (
                <label key={r.nom} className="champ">
                  <span>{r.label}</span>
                  <input className="input" name={r.nom} type="password" autoComplete="off" spellCheck={false}
                    placeholder={poses[i] ? 'Already saved. Paste a new one to replace it' : r.exemple} />
                </label>
              ))}
            </FormAdmin>
          </div>
        );
      })}
    </>
  );
}
