// Le réglage « Tools » : ouvrir tout le studio, ou garder l'espace membre seul. Il se lit dans les réglages du studio et,
// quand l'espace membre est seul, dans ceux de l'admin.
import { outils } from '@/lib/outils';
import { enregistrerOutils } from '@/app/admin/actions';
import FormAdmin from './FormAdmin';
import ChoixOutils from './ChoixOutils';

export default async function ReglagesOutils() {
  return (
    <div className="carte pad" style={{ maxWidth: 620 }}>
      <FormAdmin action={enregistrerOutils}>
        <ChoixOutils actuel={await outils()} label="Tools" />
        <p className="small muted">Nothing is deleted, and what is online stays online. With everything on, your members are also in your contacts.</p>
      </FormAdmin>
    </div>
  );
}
