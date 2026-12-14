// Les accès qui ont une date de fin (orders.expires_at) se ferment ici une fois la date passée : un abonné en cours
// d'annulation au dernier jour de sa période payée, ou un accès offert pour quelques jours (lien d'invitation).
// La fermeture ne dépend d'aucun envoi du moyen de paiement : elle tourne à la lecture de la session, au plus une
// fois par minute et par serveur. L'abonné fermé ainsi passe en « expired » et compte dans le churn à cette date.
import 'server-only';
import { q } from './db';

const G = globalThis as unknown as { __echus?: number };

export async function fermerAccesEchus(forcer = false): Promise<number> {
  if (!forcer && G.__echus && Date.now() - G.__echus < 60_000) return 0;
  G.__echus = Date.now();
  const r = await q<{ order_uuid: string }>(
    `update order_items i set is_fulfillable = false
       from orders o
      where o.uuid = i.order_uuid and i.is_fulfillable and o.expires_at is not null and o.expires_at <= now()
      returning i.order_uuid`);
  await q(
    `update orders set access_revoked_at = coalesce(access_revoked_at, expires_at),
            ended_at = case when access_granted_at is null then coalesce(ended_at, expires_at) else ended_at end,
            subscription_status = case when mode = 'subscription' and subscription_status in ('active','canceling') then 'expired' else subscription_status end
      where expires_at is not null and expires_at <= now() and (access_revoked_at is null or subscription_status in ('active','canceling'))`);
  return new Set(r.map((x) => x.order_uuid)).size;
}
