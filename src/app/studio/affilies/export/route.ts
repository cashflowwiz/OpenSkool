// Les versements dus en CSV, au format des paiements groupés (adresse, montant, devise).
import { exigerAdmin } from '@/lib/auth';
import { estEfface } from '@/lib/studio/contacts';
import { dus } from '@/lib/studio/affiliation/commissions';
import { ecrireCsv } from '@/lib/studio/contacts-outils/csv';

export async function GET() {
  await exigerAdmin();
  // Une personne effacée n'a plus d'adresse où la payer.
  const l = (await dus()).filter((d) => !estEfface(d.email));
  return new Response(ecrireCsv([['PayPal email', 'Amount', 'Currency', 'Name', 'Email'], ...l.map((d) => [d.payout_email ?? d.email, (d.du / 100).toFixed(2), d.currency, d.nom, d.email])]),
    { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="payouts-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
