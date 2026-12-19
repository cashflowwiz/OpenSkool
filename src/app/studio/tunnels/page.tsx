import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { afficherRevenu, chiffresTunnels } from '@/lib/studio/tunnels/chiffres';
import { BUTS, NOMS_BUT, type But } from '@/lib/studio/tunnels/modeles';
import Onglets from '@/components/Onglets';
import Ajout from '@/components/Ajout';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormReglages from '@/components/studio/tunnels/FormReglages';
import { classerTunnel, copierTunnel, nouveauTunnel } from './actions';
import '@/components/studio/tunnels/tunnels.css';

export const metadata = { title: 'Funnels' };

export default async function Tunnels({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  await exigerAdmin();
  const archives = (await searchParams).onglet === 'archived';
  const tous = await q<{ id: string; name: string; goal: But; archive: boolean; etapes: number }>(
    `select f.id, f.name, f.goal, f.archived_at is not null as archive, (select count(*) from funnel_steps s where s.funnel_id = f.id)::int as etapes
     from funnels f order by f.created_at desc`);
  const liste = tous.filter((t) => t.archive === archives);
  const chiffres = await chiffresTunnels(liste.map((t) => t.id), 30);
  const nArchives = tous.filter((t) => t.archive).length;
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Funnels</h1></div>
      {nArchives || archives ? <Onglets base="/studio/tunnels" actif={archives ? 'archived' : 'active'} onglets={[{ id: 'active', label: 'Active', compte: tous.length - nArchives }, { id: 'archived', label: 'Archived', compte: nArchives }]} /> : null}
      {archives ? null : (
        <div style={{ marginBottom: 16 }}>
          <Ajout label="New funnel">
            <FormReglages action={nouveauTunnel} champs={{}} bouton="Create funnel">
              <label className="champ"><span>Name</span><input className="input" name="name" maxLength={120} required autoFocus /></label>
              <fieldset className="choix-cartes">
                <legend>Goal</legend>
                {BUTS.map((b, i) => (
                  <label key={b}><input type="radio" name="goal" value={b} defaultChecked={i === 0} /><span><b>{NOMS_BUT[b].nom}</b><small>{NOMS_BUT[b].phrase}</small></span></label>
                ))}
              </fieldset>
            </FormReglages>
          </Ajout>
        </div>
      )}
      {liste.length === 0 ? (
        <div className="carte vide">{archives ? <><b>Nothing archived</b>The funnels you archive are kept here.</> : <><b>No funnel yet</b>A funnel is a series of pages that leads a visitor to sign up or buy. Create one with “New funnel”.</>}</div>
      ) : (
        <div className="carte tableau-boite">
          <table className="tableau tn-table">
            <thead><tr><th>Funnel</th><th className="nombre">Visitors</th><th className="nombre tel-non">Sign-ups</th><th className="nombre tel-non">Sales</th><th className="nombre">Revenue</th><th className="tn-periode">Last 30 days</th></tr></thead>
            <tbody>
              {liste.map((t) => {
                const c = chiffres.get(t.id)!;
                return (
                  <tr key={t.id}>
                    <td className="tn-nom"><Link href={`/studio/tunnels/${t.id}`}><b>{t.name}</b><small>{NOMS_BUT[t.goal].nom}, {t.etapes} {t.etapes === 1 ? 'step' : 'steps'}</small><small className="tel-oui">{c.inscrits} {c.inscrits === 1 ? 'sign-up' : 'sign-ups'}, {c.ventes} {c.ventes === 1 ? 'sale' : 'sales'}</small></Link></td>
                    <td className="nombre">{c.visiteurs}</td><td className="nombre tel-non">{c.inscrits}</td><td className="nombre tel-non">{c.ventes}</td><td className="nombre">{afficherRevenu(c.revenu)}</td>
                    <td>
                      <div className="tn-gestes">
                        {archives ? null : <form action={copierTunnel}><input type="hidden" name="id" value={t.id} /><BoutonEnvoi className="btn discret sm">Duplicate</BoutonEnvoi></form>}
                        <form action={classerTunnel}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="archiver" value={archives ? '0' : '1'} /><BoutonEnvoi className="btn discret sm">{archives ? 'Restore' : 'Archive'}</BoutonEnvoi></form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
