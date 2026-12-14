// Les notifications de l'espace : chacune mène à une page de l'espace.
import 'server-only';
import { q } from './db';
import { cheminSur } from './securite';
import { envoyerAnnonce } from './mails';
import { siteUrl } from './config';
import { ligneOuvre } from './paiements/acces';

export interface NouvelleNotif { title: string; body?: string; url: string }

export async function notifier(userIds: string[], n: NouvelleNotif): Promise<void> {
  const url = cheminSur(n.url, '/accueil');
  const ids = [...new Set(userIds)];
  for (let i = 0; i < ids.length; i += 200) {
    const lot = ids.slice(i, i + 200);
    const valeurs = lot.map((_, k) => `($${k + 4}, $1, $2, $3)`).join(',');
    await q(`insert into notifications (user_id, title, body, url) values ${valeurs}`,
      [n.title.slice(0, 200), (n.body ?? '').slice(0, 1000), url, ...lot]);
  }
}

// Les membres qui ont accès à un produit (ou tous les membres qui ont au moins un accès).
export async function membresAvecAcces(productId: string | null): Promise<{ id: string; email: string; email_notifications: boolean; unsubscribe_token: string }[]> {
  return q(
    `select distinct u.id, u.email, u.email_notifications, u.unsubscribe_token
     from users u
     join orders o on o.user_id = u.id
     join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
     join products p on ${ligneOuvre('i', 'p')}
     where ($1::uuid is null or p.id = $1::uuid)`,
    [productId],
  );
}

// Une annonce : notification dans l'espace pour chaque membre visé, et e-mail à ceux qui l'acceptent.
export async function annoncer(productId: string | null, n: NouvelleNotif, parEmail: boolean): Promise<{ notifies: number; emails: number }> {
  const membres = await membresAvecAcces(productId);
  await notifier(membres.map((m) => m.id), n);
  let emails = 0;
  if (parEmail) {
    const lien = `${siteUrl()}${cheminSur(n.url, '/accueil')}`;
    for (const m of membres.filter((x) => x.email_notifications)) {
      try {
        await envoyerAnnonce(m.email, n.title, n.body ?? '', lien, m.unsubscribe_token);
        emails++;
      } catch (e) {
        console.error('[annonce] e-mail non parti :', (e as Error).message);
      }
    }
  }
  return { notifies: membres.length, emails };
}

export async function nonLues(userId: string): Promise<number> {
  const [r] = await q<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and read_at is null`, [userId]);
  return Number(r?.n ?? 0);
}

export interface NotifCourte { id: string; title: string; body: string; created_at: Date; read_at: Date | null }
// Les dernières notifications, pour le menu de la cloche (il n'y a pas de page dédiée).
export async function dernieres(userId: string, n = 20): Promise<NotifCourte[]> {
  return q<NotifCourte>(`select id, title, body, created_at, read_at from notifications where user_id = $1 order by created_at desc limit ${Math.min(50, n)}`, [userId]);
}

