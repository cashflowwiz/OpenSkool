// L'export des contacts en CSV, avec les mêmes filtres que la liste.
import { exigerAdmin } from '@/lib/auth';
import { chercherContacts } from '@/lib/studio/contacts';
import { champsPersonnalises } from '@/lib/studio/contacts-outils/champs';
import { ecrireCsv } from '@/lib/studio/contacts-outils/csv';

export async function GET(req: Request) {
  await exigerAdmin();
  const p = new URL(req.url).searchParams;
  const champs = await champsPersonnalises();
  const lignes: unknown[][] = [['Email', 'First name', 'Last name', 'Phone', 'Tags', 'Email status', 'SMS status', 'Source', 'Added', ...champs.map((c) => c.label)]];
  for (let d = 0; ; d += 200) {
    const { lignes: lot } = await chercherContacts({ texte: p.get('q') ?? undefined, tag: p.get('tag') ?? undefined, statut: p.get('statut') ?? undefined, limite: 200, decalage: d });
    for (const c of lot) lignes.push([c.email, c.first_name, c.last_name, c.phone, c.tags.join(', '), c.email_status, c.sms_status, c.source, new Date(c.created_at).toISOString(), ...champs.map((x) => c.fields?.[x.key])]);
    if (lot.length < 200) break;
  }
  return new Response(ecrireCsv(lignes), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="contacts-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
