import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { chercherContacts, nomComplet, tags } from '@/lib/studio/contacts';
import { dateCourte, initiales } from '@/lib/format';
import { one } from '@/lib/db';
import Onglets from '@/components/Onglets';
import Ajout from '@/components/Ajout';
import FormAdmin from '@/components/FormAdmin';
import Confirmer from '@/components/Confirmer';
import TableContacts from '@/components/studio/contacts/TableContacts';
import { creerContact, creerTag, importer, renommerTag, supprimerTag } from './actions';
import './contacts.css';

export const metadata = { title: 'Contacts' };
export const maxDuration = 300;

const PAR_PAGE = 50;
const STATUTS: [string, string][] = [['', 'Everyone'], ['customers', 'Customers'], ['sms', 'SMS allowed'], ['unsubscribed', 'Unsubscribed']];
const ETAT_EMAIL: Record<string, [string, string] | null> = {
  active: null, unconfirmed: ['Not confirmed', 'orange'], unsubscribed: ['Unsubscribed', ''], bounced: ['Bounced', 'rouge'], complained: ['Marked as spam', 'rouge'],
};

export default async function Contacts({ searchParams }: { searchParams: Promise<{ onglet?: string; q?: string; tag?: string; statut?: string; page?: string }> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const onglet = ['tags', 'import'].includes(sp.onglet ?? '') ? sp.onglet! : 'people';
  const [listeTags, total] = await Promise.all([tags(), one<{ n: number }>(`select count(*)::int as n from contacts where deleted_at is null`)]);
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Contacts</h1></div>
      <Onglets base="/studio/contacts" actif={onglet} onglets={[
        { id: 'people', label: 'People', compte: Number(total!.n) }, { id: 'tags', label: 'Tags', compte: listeTags.length }, { id: 'import', label: 'Import' },
      ]} />
      {onglet === 'people' ? <Personnes sp={sp} listeTags={listeTags} aucun={Number(total!.n) === 0} /> : onglet === 'tags' ? (
        <>
          <div style={{ marginBottom: 16 }}>
            <Ajout label="Add a tag"><FormAdmin action={creerTag} bouton="Add tag"><label className="champ"><span>Name</span><input className="input" name="name" maxLength={60} required autoFocus /></label></FormAdmin></Ajout>
          </div>
          {listeTags.length === 0 ? <div className="carte vide"><b>No tags yet</b>Tags group your contacts: who signed up where, who bought what.</div> : (
            <div className="carte">
              {listeTags.map((t) => (
                <div key={t.id} className="tag-ligne">
                  <div className="t">{t.name}</div>
                  <Link className="lien small" href={`/studio/contacts?tag=${t.id}`}>{t.contacts} {t.contacts === 1 ? 'contact' : 'contacts'}</Link>
                  <Ajout geste label="Rename" titre={`Rename “${t.name}”`} carte={false}>
                    <FormAdmin action={renommerTag}><input type="hidden" name="id" value={t.id} /><label className="champ"><span>Name</span><input className="input" name="name" defaultValue={t.name} maxLength={60} required /></label></FormAdmin>
                  </Ajout>
                  <Confirmer action={supprimerTag} champs={{ id: t.id }} question={t.contacts ? `Remove it from ${t.contacts} ${t.contacts === 1 ? 'contact' : 'contacts'}?` : 'Delete this tag?'} classe="btn discret sm" />
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="admin-liste" style={{ maxWidth: 620 }}>
          <div className="carte admin-item"><div className="t"><b>Coming from systeme.io?</b><small>Bring over your contacts with your courses, products and funnels.</small></div><Link className="btn sm" href="/studio/reprise">Open</Link></div>
          <div className="carte pad"><FormAdmin action={importer} bouton="Import contacts" enCours="Importing…">
            <label className="champ"><span>CSV file</span><input className="input" type="file" name="fichier" accept=".csv,text/csv" required />
              <small>The first row names the columns: Email, First name, Last name, Phone, Tags, Status, and the names of your custom fields. People marked as unsubscribed stay unsubscribed.</small></label>
            <div className="grille-2">
              <label className="champ"><span>Tag to add <em>(optional)</em></span><input className="input" name="tag" maxLength={60} list="tags-import" /><datalist id="tags-import">{listeTags.map((t) => <option key={t.id} value={t.name} />)}</datalist></label>
              <label className="champ"><span>Country code <em>(optional)</em></span><input className="input" name="indicatif" inputMode="tel" placeholder="+1" maxLength={5} /><small>For phone numbers written without one.</small></label>
            </div>
            <label className="case"><input type="checkbox" name="accord" /><span>These people agreed to receive emails from me.</span></label>
          </FormAdmin></div>
        </div>
      )}
    </>
  );
}

async function Personnes({ sp, listeTags, aucun }: { sp: { q?: string; tag?: string; statut?: string; page?: string }; listeTags: { id: string; name: string }[]; aucun: boolean }) {
  const page = Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? '1', 10) || 1));
  const { lignes, total } = await chercherContacts({ texte: sp.q, tag: sp.tag, statut: sp.statut, limite: PAR_PAGE, decalage: (page - 1) * PAR_PAGE });
  const adresse = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q: sp.q, tag: sp.tag, statut: sp.statut, ...o }).filter((x): x is [string, string] => Boolean(x[1])));
    return `/studio/contacts${p.size ? `?${p}` : ''}`;
  };
  const ajout = (
    <Ajout label="Add a contact">
      <FormAdmin action={creerContact} bouton="Add contact">
        <div className="grille-2">
          <label className="champ"><span>Email</span><input className="input" name="email" type="email" maxLength={254} /></label>
          <label className="champ"><span>Phone</span><input className="input" name="phone" type="tel" placeholder="+44 7700 900123" maxLength={40} /></label>
          <label className="champ"><span>First name</span><input className="input" name="first_name" maxLength={80} /></label>
          <label className="champ"><span>Last name</span><input className="input" name="last_name" maxLength={80} /></label>
        </div>
        <label className="champ"><span>Tag <em>(optional)</em></span><input className="input" name="tag" maxLength={60} list="tags-ajout" /><datalist id="tags-ajout">{listeTags.map((t) => <option key={t.id} value={t.name} />)}</datalist></label>
      </FormAdmin>
    </Ajout>
  );
  if (aucun) return <><div style={{ marginBottom: 16 }}>{ajout}</div><div className="carte vide"><b>No contacts yet</b>Publish a funnel with a form, <Link className="lien" href="/studio/contacts?onglet=import">import a file</Link>, or add someone by hand.</div></>;
  return (
    <>
      <div style={{ marginBottom: 16 }}>{ajout}</div>
      <form className="barre-filtres" action="/studio/contacts">
        <input className="input" type="search" name="q" defaultValue={sp.q} placeholder="Search a name, email or phone" aria-label="Search" />
        <select className="select" name="tag" defaultValue={sp.tag ?? ''} aria-label="Tag"><option value="">Any tag</option>{listeTags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        {sp.statut ? <input type="hidden" name="statut" value={sp.statut} /> : null}
        <button className="btn" type="submit">Search</button>
        <div className="segments fin">{STATUTS.map(([v, l]) => <Link key={v} href={adresse({ statut: v || undefined, page: undefined })} aria-current={(sp.statut ?? '') === v ? 'page' : undefined}>{l}</Link>)}</div>
      </form>
      {lignes.length === 0 ? <div className="carte vide"><b>No one matches</b><Link className="lien" href="/studio/contacts">Clear the search</Link></div> : (
        <TableContacts tags={listeTags.map((t) => t.name)} lignes={lignes.map((c) => {
          const nom = nomComplet(c);
          return { id: c.id, nom, sous: c.email && c.email !== nom ? c.email : null, initiales: initiales([c.first_name, c.last_name].filter(Boolean).join(' ') || null, c.email ?? c.phone ?? '?'), telephone: c.phone, tags: c.tags, etat: ETAT_EMAIL[c.email_status] ?? null, ajoute: dateCourte(c.created_at) };
        })} />
      )}
      <div className="pagination">
        <span className="small muted">{total} {total === 1 ? 'contact' : 'contacts'}{total > PAR_PAGE ? `, page ${page} of ${Math.ceil(total / PAR_PAGE)}` : ''}</span>
        <div className="ligne">
          {page > 1 ? <Link className="btn sm" href={adresse({ page: String(page - 1) })}>Previous</Link> : null}
          {page * PAR_PAGE < total ? <Link className="btn sm" href={adresse({ page: String(page + 1) })}>Next</Link> : null}
          {total > 0 ? <a className="btn discret sm" href={`/studio/contacts/export${adresse({ page: undefined }).slice('/studio/contacts'.length)}`}>Export as CSV</a> : null}
        </div>
      </div>
    </>
  );
}
