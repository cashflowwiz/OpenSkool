// L'export des commandes en CSV, avec les mêmes filtres que la liste. Les cellules qui ressemblent à une formule sont
// neutralisées (src/lib/studio/contacts-outils/csv.ts).
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { estEfface, nomMontre } from '@/lib/studio/contacts';
import { ecrireCsv } from '@/lib/studio/contacts-outils/csv';
import { chercherVentes } from '@/lib/studio/ventes/liste';

export const dynamic = 'force-dynamic';
const decimal = (cents: number) => (Number(cents) / 100).toFixed(2);

export async function GET(req: Request) {
  await exigerAdmin();
  const p = new URL(req.url).searchParams;
  const filtre = { texte: p.get('q') ?? undefined, etat: p.get('etat') ?? undefined, offre: p.get('offre') ?? undefined, du: p.get('du') ?? undefined, au: p.get('au') ?? undefined };
  const lignes: unknown[][] = [['Order', 'Date', 'Status', 'Test', 'Name', 'Email', 'Items', 'Currency', 'Paid', 'Refunded', 'Net', 'Coupon', 'Funnel', 'Affiliate']];
  for (let page = 1; ; page++) {
    const lot = await chercherVentes(filtre, fuseau(), page, 500);
    for (const v of lot) {
      lignes.push([v.number, new Date(v.at).toISOString(), v.status, v.test ? 'yes' : 'no', ...(estEfface(v.email) ? [nomMontre(v.nom, v.email), null] : [v.nom, v.email]), v.offres, v.currency, decimal(v.encaisse), decimal(v.rembourse), decimal(v.encaisse - v.rembourse), v.coupon, v.tunnel, v.affilie]);
    }
    if (lot.length < 500) break;
  }
  return new Response(ecrireCsv(lignes), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
