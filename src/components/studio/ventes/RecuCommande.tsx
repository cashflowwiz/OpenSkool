// Ce que l'acheteur vient de prendre : les lignes payées, ses fichiers, la porte de l'espace membre. Posé par le bloc
// « Order summary » des pages de remerciement, et par /paiement/merci quand le tunnel n'en a pas.
import Link from 'next/link';
import { utilisateurCourant } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { one, q } from '@/lib/db';
import { montant } from '@/lib/studio/argent';
import type { Dons } from '@/lib/studio/ventes/acces';
import { calculer, phraseSuite, type Suite } from '@/lib/studio/ventes/calcul';
import { caisseCourante, type Caisse } from '@/lib/studio/ventes/jeton';
import { lireEtapeVente } from '@/lib/studio/ventes/lecture';
import './caisse.css';

interface Ligne { id: string; title: string; amount_cents: number; discount_cents: number; plan: Suite | null; grants: Dons; access_active: boolean }

function Commande({ titre, lignes, devise, code }: { titre: string; lignes: Pick<Ligne, 'id' | 'title' | 'amount_cents' | 'discount_cents' | 'plan'>[]; devise: string; code: string | null }) {
  const remise = lignes.reduce((s, l) => s + l.discount_cents, 0), total = lignes.reduce((s, l) => s + l.amount_cents, 0) - remise;
  const suites = lignes.filter((l) => l.plan && l.plan.amount_cents > 0);
  return (
    <div className="ve-cadre">
      <h3>{titre}</h3>
      <div className="ve-recap">
        {lignes.map((l) => <div key={l.id}><span>{l.title}</span><span>{montant(l.amount_cents, devise)}</span></div>)}
        {remise > 0 ? <div className="ve-detail"><span>Discount {code}</span><span>-{montant(remise, devise)}</span></div> : null}
        <div className="ve-total"><span>Total paid</span><span>{montant(total, devise)}</span></div>
      </div>
      {suites.length ? <div className="ve-ensuite">{suites.map((l) => <span key={l.id}>{l.title}: {phraseSuite(l.plan!, devise, fuseau())}</span>)}</div> : null}
    </div>
  );
}

/** La commande payée du visiteur, sur ce tunnel ; rien tant qu'il n'a rien acheté. */
export default async function RecuCommande({ funnelId, caisse }: { funnelId?: string; caisse?: Caisse }) {
  const c = caisse ?? await caisseCourante();
  if (!c || c.status !== 'paid' || (funnelId && c.funnel_id !== funnelId)) return null;
  const v = await one<{ number: string; code: string | null }>(`select s.number, p.code from sales s left join coupons p on p.id = s.coupon_id where s.id = $1`, [c.sale_id]);
  const lignes = await q<Ligne>(
    `select id, title, amount_cents, discount_cents, plan, grants, access_active from sale_items where sale_id = $1 and status in ('paid','refunded') order by position, created_at`, [c.sale_id]);
  if (!v || !lignes.length) return null;
  const actives = lignes.filter((l) => l.access_active), fichiers = actives.flatMap((l) => l.grants.files ?? []);
  const espace = actives.some((l) => l.grants.whole_space || l.grants.courses?.length);
  const connecte = espace && (await utilisateurCourant());
  return (
    <div className="ve ve-recu">
      <Commande titre={`Order #${v.number}`} lignes={lignes} devise={c.currency} code={v.code} />
      {fichiers.length ? <div className="ve-cadre"><h3>Your files</h3><ul>{fichiers.map((f) => <li key={f.url}><a className="ve-lien" href={f.url} target="_blank" rel="noopener noreferrer">{f.name}</a></li>)}</ul></div> : null}
      {espace ? <Link className="ve-btn plein" href={connecte ? '/accueil' : '/connexion'}>{connecte ? 'Open the members area' : 'Log in to the members area'}</Link> : null}
    </div>
  );
}

/** Dans l'éditeur : ce que verrait l'acheteur de l'offre principale du tunnel. */
export async function RecuApercu({ funnelId }: { funnelId: string }) {
  const bon = await one<{ id: string }>(`select id from funnel_steps where funnel_id = $1 and kind = 'checkout' order by published desc, position limit 1`, [funnelId]);
  const p = bon ? (await lireEtapeVente(bon.id))?.prix.find((x) => x.role === 'main') : null;
  if (!p) return <div className="tp-vide">The order shows here after a purchase.</div>;
  return <div className="ve ve-recu"><Commande titre="Order #1" devise={p.currency} code={null} lignes={[{ id: p.id, title: p.offre, amount_cents: calculer([{ prix: p, role: 'main' }], null, new Date()).total_cents, discount_cents: 0, plan: null }]} /></div>;
}
