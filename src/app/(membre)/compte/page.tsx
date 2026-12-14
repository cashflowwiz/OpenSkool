import { exigerUtilisateur } from '@/lib/auth';
import { q, num } from '@/lib/db';
import { dateCourte, euros } from '@/lib/format';
import Nav from '@/components/Nav';
import Onglets from '@/components/Onglets';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { Externe } from '@/components/icones';
import { deconnexion } from '@/app/connexion/actions';
import { deconnexionPartout } from '@/app/actions';
import FormProfil from './FormProfil';
import Pied from '@/components/Pied';

export const metadata = { title: 'Mon compte' };

const RYTHME: Record<string, string> = { month: 'par mois', biweekly: 'toutes les 2 semaines', trimester: 'par trimestre', semester: 'par semestre', year: 'par an' };

interface Commande {
  uuid: string; provider: string; produits: string | null; mode: string | null; interval: string | null; subscription_status: string | null;
  current_period_ends_at: string | null; amount_excl_tax: string | null;
  currency: string | null; first_paid_at: Date | null; access_granted_at: Date | null; customer_order_url: string | null; manage_url: string | null; acces: boolean;
  ttc: string | null;
}

function etat(c: Commande): { label: string; couleur: string; detail?: string } {
  const fin = c.current_period_ends_at ? dateCourte(c.current_period_ends_at) : null;
  if (c.access_granted_at) return c.acces ? { label: 'Offert', couleur: 'violet' } : { label: 'Terminé', couleur: '' };
  if (c.mode === 'subscription') {
    if (c.subscription_status === 'active') return { label: 'Actif', couleur: 'vert', detail: fin ? `Prochain paiement le ${fin}` : undefined };
    if (c.subscription_status === 'canceling') return { label: 'Résilié', couleur: 'orange', detail: fin ? `Accès jusqu'au ${fin}` : undefined };
    if (c.subscription_status === 'past_due') return { label: 'Paiement en échec', couleur: 'rouge', detail: 'Mettez à jour votre carte pour retrouver l\'accès.' };
    return { label: 'Terminé', couleur: '', detail: fin ? `Fin le ${fin}` : undefined };
  }
  return c.acces ? { label: 'Acheté', couleur: 'vert' } : { label: 'Remboursé ou annulé', couleur: '' };
}

// La page où le client gère son abonnement : chez Whop, la page manage_url de l'adhésion (à défaut, la liste de ses
// abonnements Whop) ; chez Stripe, le portail client, ouvert au clic (/compte/abonnement).
const WHOP_ABONNEMENTS = 'https://whop.com/@me/settings/memberships/';
function gestion(c: Commande): string | null {
  if (c.provider === 'whop') return c.manage_url ?? WHOP_ABONNEMENTS;
  if (c.provider === 'stripe') return `/compte/abonnement?commande=${encodeURIComponent(c.uuid)}`;
  return c.manage_url;
}

const STATUT_PAIEMENT: Record<string, [string, string]> = {
  succeeded: ['Payé', 'vert'], refunded: ['Remboursé', 'orange'], chargeback: ['Contesté', 'rouge'], failed: ['Échoué', 'rouge'],
  processing: ['En cours', ''], started: ['En cours', ''], canceled: ['Annulé', ''],
};

export default async function Compte({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  const u = await exigerUtilisateur('/compte');
  // Profil en premier, ouvert d'office : la déconnexion y est à portée de main.
  const onglet = ['profil', 'achats', 'paiements'].includes((await searchParams).onglet ?? '') ? (await searchParams).onglet! : 'profil';

  const [profil] = await q<{ prenom: string | null; nom: string | null; liens: string[]; lieux: { ville: string; pays: string }[] }>(
    `select prenom, nom, liens, lieux from users where id = $1`, [u.id]);
  const commandes = await q<Commande>(
    `select o.uuid, o.provider, o.mode, o.interval, o.subscription_status, o.current_period_ends_at::text,
       o.amount_excl_tax, o.currency, o.first_paid_at, o.access_granted_at, o.customer_order_url, o.manage_url,
       (select string_agg(coalesce(g.titre, p.title, i.title), ', ') from order_items i left join acces_global g on g.product_uuid = i.product_uuid
          left join products p on p.payment_ref = i.product_uuid or 'formation:' || p.id::text = i.product_uuid where i.order_uuid = o.uuid) as produits,
       exists (select 1 from order_items i where i.order_uuid = o.uuid and i.is_fulfillable) as acces,
       (select p.amount_incl_tax from payments p where p.order_uuid = o.uuid and p.status in ('succeeded','refunded') order by p.paid_at desc limit 1) as ttc
     from orders o where o.user_id = $1 and o.deleted_at is null order by coalesce(o.first_paid_at, o.remote_created_at) desc`, [u.id]);
  const paiements = await q<{ uuid: string; status: string; paid_at: Date | null; amount_incl_tax: string | null; currency: string | null; produits: string | null; customer_order_url: string | null }>(
    `select p.uuid, p.status, p.paid_at, p.amount_incl_tax, p.currency, coalesce(p.receipt_url, o.customer_order_url) as customer_order_url,
       (select string_agg(coalesce(g.titre, pr.title, i.title), ', ') from order_items i left join acces_global g on g.product_uuid = i.product_uuid
          left join products pr on pr.payment_ref = i.product_uuid or 'formation:' || pr.id::text = i.product_uuid where i.order_uuid = o.uuid) as produits
     from payments p join orders o on o.uuid = p.order_uuid
     where o.user_id = $1 and p.paid_at is not null order by p.paid_at desc limit 200`, [u.id]);

  return (
    <>
      <Nav u={u} actif="compte" />
      <main className="page etroite">
        <div className="entete-page">
          <div>
            <h1 className="titre-page">Mon compte</h1>
            <p className="sous-titre">{u.email}</p>
          </div>
        </div>
        <Onglets base="/compte" actif={onglet} onglets={[{ id: 'profil', label: 'Profil' }, { id: 'achats', label: 'Mes achats' }, { id: 'paiements', label: 'Paiements et factures' }]} />

        {onglet === 'achats' ? (
          commandes.length === 0 ? (
            <div className="carte vide"><b>Aucun achat sur cette adresse</b>Si vous avez payé avec une autre adresse e-mail, connectez-vous avec celle-ci.</div>
          ) : (
            <div className="admin-liste">
              {commandes.map((c) => {
                const e = etat(c);
                const montant = c.ttc ?? c.amount_excl_tax;
                return (
                  <div key={c.uuid} className="carte admin-item">
                    <div className="t">
                      <b>{c.produits ?? 'Commande'}</b>
                      <small>
                        {[
                          c.access_granted_at ? 'Accès offert' : `${montant ? euros(num(montant), c.currency ?? undefined, 2) : ''}${c.mode === 'subscription' && c.interval ? ` ${RYTHME[c.interval] ?? ''}` : ''}`.trim(),
                          c.first_paid_at ? `depuis le ${dateCourte(c.first_paid_at)}` : '',
                        ].filter(Boolean).join(' · ')}
                      </small>
                      {e.detail ? <small style={{ display: 'block', marginTop: 2 }}>{e.detail}</small> : null}
                    </div>
                    <span className={`badge ${e.couleur}`}>{e.label}</span>
                    {c.access_granted_at ? null : c.mode === 'subscription' && gestion(c) ? (
                      <a className="btn sm" href={gestion(c)!} target={c.provider === 'stripe' ? undefined : '_blank'} rel="noopener noreferrer">
                        Gérer l&apos;abonnement <Externe size={14} />
                      </a>
                    ) : c.customer_order_url ? (
                      <a className="btn sm" href={c.customer_order_url} target="_blank" rel="noopener noreferrer">Voir le reçu <Externe size={14} /></a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )
        ) : null}

        {onglet === 'paiements' ? (
          paiements.length === 0 ? (
            <div className="carte vide"><b>Aucun paiement</b>Vos paiements et vos factures apparaîtront ici.</div>
          ) : (
            <div className="carte tableau-boite">
              <table className="tableau">
                <thead><tr><th>Date</th><th>Achat</th><th className="nombre">Montant</th><th>Statut</th><th /></tr></thead>
                <tbody>
                  {paiements.map((p) => {
                    const [label, couleur] = STATUT_PAIEMENT[p.status] ?? [p.status, ''];
                    const facture = p.customer_order_url;
                    return (
                      <tr key={p.uuid}>
                        <td className="tnum" style={{ whiteSpace: 'nowrap' }}>{dateCourte(p.paid_at)}</td>
                        <td>{p.produits ?? '—'}</td>
                        <td className="nombre">{p.amount_incl_tax ? euros(num(p.amount_incl_tax), p.currency ?? undefined, 2) : '—'}</td>
                        <td><span className={`badge ${couleur}`}>{label}</span></td>
                        <td className="nombre">{facture ? <a className="lien small" href={facture} target="_blank" rel="noopener noreferrer">Facture</a> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {onglet === 'profil' ? (
          <div className="carte pad" style={{ display: 'grid', gap: 28 }}>
            <FormProfil id={u.id} email={u.email} prenom={profil.prenom} nom={profil.nom} photo={u.photo_maj ? `/api/photo/${u.id}?v=${new Date(u.photo_maj).getTime()}` : null} liens={Array.isArray(profil.liens) ? profil.liens : []} lieux={Array.isArray(profil.lieux) ? profil.lieux : []} emails={u.email_notifications} />
            <div className="ligne">
              <form action={deconnexion}><BoutonEnvoi className="btn">Se déconnecter</BoutonEnvoi></form>
              <form action={deconnexionPartout}><BoutonEnvoi className="btn discret">Déconnecter tous mes appareils</BoutonEnvoi></form>
            </div>
          </div>
        ) : null}
      </main>
      <Pied />
    </>
  );
}
