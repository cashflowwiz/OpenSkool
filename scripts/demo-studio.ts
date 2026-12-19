// Les données de démonstration du studio (adresses @example.com) : contacts, offres, ventes, abonnements, affiliés.
// Appelé par scripts/seed.ts, sur la base locale seulement. Rejouable : ne fait rien si une offre existe déjà.
import { q, one } from '../src/lib/db';
import { jeton } from '../src/lib/securite';
import { activer, creerAutomatisation } from '../src/lib/studio/automatisations/donnees';
import { ecrireExpediteur } from '../src/lib/studio/expediteur';
import { ajouterEtape, creerSequence, ecrireEtape } from '../src/lib/studio/messages/edition';
import { lireEtape as lireEtapeSequence, replanifierSequence } from '../src/lib/studio/messages/sequences';
import { creerTunnel, enregistrerPage, enregistrerPrix, lireEtapes, majReglages } from '../src/lib/studio/tunnels/etapes';
import { STYLE_DEFAUT, idBloc, type Bloc, type Formule, type Page } from '../src/lib/studio/tunnels/pages';
import { ecrireProgramme, PROGRAMME_DEFAUT } from '../src/lib/studio/affiliation/programme';

const JOUR = 86400e3;
const il_y_a = (j: number, h = 0) => new Date(Date.now() - j * JOUR - h * 3600e3).toISOString();
// Une suite fixe : la même démonstration à chaque fois.
let graine = 7;
const hasard = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
const parmi = <T,>(l: T[]): T => l[Math.floor(hasard() * l.length)];

const PRENOMS = ['Amara', 'Noah', 'Sofia', 'Liam', 'Mei', 'Omar', 'Elena', 'Kofi', 'Hana', 'Lucas', 'Priya', 'Mateo', 'Ingrid', 'Yusuf', 'Clara', 'Diego', 'Nina', 'Tom', 'Aisha', 'Viktor', 'Julia', 'Samir', 'Emma', 'Kenji', 'Laura', 'Pedro', 'Maya', 'Felix', 'Leila', 'Oscar'];
const NOMS = ['Silva', 'Okafor', 'Berg', 'Tanaka', 'Rossi', 'Novak', 'Haddad', 'Moreau', 'Costa', 'Lindqvist', 'Patel', 'Garcia', 'Keller', 'Mensah', 'Petrov'];

const SEQUENCE = [
  { subject: 'Your guide is here, {{first_name|there}}', preview: 'Start with page 4', body: 'Hi {{first_name|there}},\n\nHere is your guide. If you only have ten minutes, read page 4: it shows how to find the price your customers already have in mind.\n\nTomorrow I will send you the mistake almost everyone makes on a first offer.\n\nTalk soon' },
  { subject: 'The mistake on almost every first offer', preview: 'It is not the price', body: 'Hi {{first_name|there}},\n\nMost first offers fail because they promise **too many things**.\n\nPick one result. Say who it is for. Say how long it takes. Then look at your price again.\n\nReply with your sentence, I read every answer.' },
  { subject: 'Want to build it with me?', preview: 'The workshop is open', body: 'Hi {{first_name|there}},\n\nThe Launch Workshop takes you from an idea to your first sale: the offer, the price and the page.\n\nYou work at your own pace and keep access for life.' },
];
const ENVOIS = [
  { subject: 'What I changed after 40 customer calls', preview: 'Three answers came back every time', jour: 24, body: 'Hi {{first_name|there}},\n\nI spent the month on the phone with customers. Three answers came back every time.\n\n- They wanted **fewer modules**, not more\n- They bought for the templates\n- They almost left at the price page\n\nSo I rewrote the page. Here is what it looks like now.' },
  { subject: 'A question about your offer', preview: 'It takes one minute to answer', jour: 9, body: 'Hi {{first_name|there}},\n\nWhat stops you from selling your offer today: the idea, the price or the traffic?\n\nHit reply and tell me. I will answer the most common one next week.' },
];

// La page de vente de l'atelier : deux colonnes et une vidéo, le programme, un avis, les deux formules, les questions.
export function pageDeVente(caisse: string, prix: string[]): Page {
  const t = (text: string, size: 'md' | 'lg' | 'xl', align: 'left' | 'center' = 'center', level: 1 | 2 | 3 = 2): Bloc => ({ id: idBloc(), type: 'heading', text, level, size, align });
  const p = (md: string, align: 'left' | 'center' = 'center', size: 'sm' | 'md' | 'lg' = 'md'): Bloc => ({ id: idBloc(), type: 'text', md, size, align, muted: true });
  const bouton = (align: 'left' | 'center'): Bloc => ({ id: idBloc(), type: 'button', label: 'Join the workshop', note: '$97, or three payments of $37', action: 'next', step: '', url: '', size: 'lg', full: false, align, look: 'solid' });
  const section = (blocks: Bloc[], background = '', width: 'normal' | 'narrow' | 'wide' = 'normal'): Bloc => ({ id: idBloc(), type: 'section', background, padding: 'lg', width, blocks });
  const formule = (name: string, i: number, note: string, featured: boolean): Formule => ({ name, price_id: prix[i], price_text: '', note, features: ['The full workshop', 'The community', 'Lifetime access'], button: 'Choose', action: 'step', step: caisse, url: '', featured });
  return { style: { ...STYLE_DEFAUT, width: 'wide' }, blocks: [
    section([{ id: idBloc(), type: 'columns', ratio: '1-1', valign: 'center', cols: [
      [t('From an idea to your first sale in one weekend', 'lg', 'left', 1), p('The Launch Workshop walks you through the offer, the price and the page, in that order.', 'left', 'lg'), bouton('left')],
      [{ id: idBloc(), type: 'video', url: 'https://vimeo.com/76979871' }],
    ] }], '', 'wide'),
    section([t('What you work on', 'lg'), { id: idBloc(), type: 'columns', ratio: '1-1', valign: 'top', cols: [
      [t('1. The offer', 'md', 'left', 3), p('One result, for one person, in a set time.', 'left')],
      [t('2. The price', 'md', 'left', 3), p('The number your customers already have in mind.', 'left')],
      [t('3. The page', 'md', 'left', 3), p('A page that says it clearly, online the same day.', 'left')],
    ] }], '#f5f5f7', 'wide'),
    section([{ id: idBloc(), type: 'testimonial', quote: 'I had been thinking about my offer for a year. I wrote it on Saturday and sold it on Monday.', name: 'Nina Keller', role: 'Photographer', photo: '' }], '', 'narrow'),
    section([t('Two ways to pay', 'lg'), { id: idBloc(), type: 'pricing', plans: [
      formule('Pay once', 0, '', true),
      formule('Three payments', 1, '', false),
    ] }], '#f5f5f7'),
    section([t('Questions', 'lg'), { id: idBloc(), type: 'faq', items: [
      { q: 'When do I get access?', a: 'Right after your order. You also receive an email with your login link.' },
      { q: 'How long does it take?', a: 'Two days if you do it in one go. You can also take your time: the lessons stay open.' },
    ] }, bouton('center')], '', 'narrow'),
  ] };
}

export async function demoStudio(): Promise<void> {
  if (await one(`select 1 from offers limit 1`)) return;

  const tags: Record<string, string> = {};
  for (const n of ['Lead', 'Customer', 'Newsletter', 'Webinar', 'VIP']) tags[n] = (await one<{ id: string }>(`insert into tags (name) values ($1) on conflict (name) do update set name = excluded.name returning id`, [n]))!.id;
  await q(`insert into contact_fields (key, label, type, options, position) values ('goal','Main goal','select','["Start a business","Grow my audience","Sell a course"]',1), ('company','Company','text','[]',2) on conflict do nothing`);

  const cours = await one<{ id: string }>(`select id from products order by position limit 1`);
  const offre = async (name: string, description: string, grants: object, prix: { type: string; cents: number; interval?: string; installments?: number; label?: string }[]) => {
    const o = (await one<{ id: string }>(`insert into offers (name, description, grants) values ($1,$2,$3) returning id`, [name, description, JSON.stringify(grants)]))!.id;
    const ids: string[] = [];
    for (const [i, p] of prix.entries()) ids.push((await one<{ id: string }>(`insert into prices (offer_id, label, type, amount_cents, currency, interval, installments, position) values ($1,$2,$3,$4,'USD',$5,$6,$7) returning id`, [o, p.label ?? '', p.type, p.cents, p.interval ?? null, p.installments ?? null, i]))!.id);
    return { id: o, prix: ids, cents: prix[0].cents, name };
  };
  const atelier = await offre('Launch Workshop', 'The method to design, price and sell a first offer.', { courses: cours ? [cours.id] : [], tags: [tags.Customer] }, [{ type: 'one_time', cents: 9700, label: 'Pay once' }, { type: 'payment_plan', cents: 3700, interval: 'month', installments: 3, label: 'Three payments' }]);
  const modeles = await offre('Page Templates Pack', 'Twelve ready-made pages to start from.', { tags: [tags.Customer] }, [{ type: 'one_time', cents: 2700 }]);
  const coaching = await offre('Offer Review Call', 'One hour to go through your offer together.', { tags: [tags.VIP] }, [{ type: 'one_time', cents: 19700 }]);
  const club = await offre('Creators Club', 'A live session every month and the full library.', { whole_space: true, tags: [tags.Customer] }, [{ type: 'subscription', cents: 3900, interval: 'month' }]);

  // Deux tunnels en ligne : un guide gratuit, et la vente de l'atelier avec son ajout, son upsell et son downsell.
  const enLigne = (id: string) => q(`update funnel_steps set published = true where funnel_id = $1`, [id]);
  const guide = await creerTunnel('Price Your First Offer', 'audience');
  const [inscription, merciGuide] = await lireEtapes(guide);
  // La séquence qui suit l'inscription au guide.
  const suite = await creerSequence('Price your first offer');
  const messages: string[] = [];
  for (const [i, m] of SEQUENCE.entries()) {
    const etape = (await lireEtapeSequence(await ajouterEtape(suite, 'email')))!;
    await ecrireEtape(etape, { subject: m.subject, preview: m.preview, body_md: m.body, delay_minutes: i * 1440, send_time: i ? '09:00' : null, days: i ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6] }, true);
    messages.push(etape.id);
  }
  await majReglages(inscription.id, { tags: [tags.Lead, tags.Newsletter], sequence: suite });
  await enLigne(guide);
  const lancement = await creerTunnel('Launch Workshop', 'sell');
  const etapes = new Map((await lireEtapes(lancement)).map((e) => [e.kind as string, e.id]));
  for (const e of await lireEtapes(lancement)) {
    if (e.kind === 'sales') { const r = await enregistrerPage(e.id, pageDeVente(etapes.get('checkout')!, atelier.prix), null); if (!r.ok) throw new Error(r.erreur); }
    if (e.kind === 'checkout') await enregistrerPrix(e.id, { main: atelier.prix, bumps: [{ price_id: modeles.prix[0], headline: 'Add the Page Templates Pack', description: 'Twelve ready-made pages to start from.' }] });
    if (e.kind === 'upsell') await enregistrerPrix(e.id, { main: coaching.prix, bumps: [] });
    if (e.kind === 'downsell') await enregistrerPrix(e.id, { main: club.prix, bumps: [] });
  }
  await enLigne(lancement);

  await ecrireExpediteur({ nom: 'Demo', email: '', repondre_a: 'hello@example.com', adresse_postale: '1 Example Street, Example City' });
  for (const [nom, modele] of [['Welcome after a sign-up', 'welcome'], ['Follow-up after a purchase', 'purchase']]) {
    const r = await activer(await creerAutomatisation(nom, modele));
    if (r.erreur) console.warn(`Automation left off: ${nom} (${r.erreur})`);
  }
  await creerAutomatisation('Failed subscription payment', 'failed-payment');

  const vues: { etape: string; visiteur: string; at: string }[] = [];
  const visiter = (visiteur: string, jour: number, ...liste: (string | undefined)[]) => {
    const heure = 1 + Math.floor(hasard() * 20);
    liste.forEach((etape, k) => { if (etape) vues.push({ etape, visiteur, at: new Date(Date.now() - jour * JOUR - heure * 3600e3 + k * 90e3).toISOString() }); });
  };

  await ecrireProgramme({ ...PROGRAMME_DEFAUT, actif: true });
  const affilies: string[] = [];
  const contacts: { id: string; jour: number; affilie: string | null }[] = [];
  for (let i = 0; i < 64; i++) {
    const prenom = PRENOMS[i % PRENOMS.length], nom = NOMS[(i * 7) % NOMS.length];
    const jour = Math.floor(hasard() * 88);
    const affilie = affilies.length && hasard() < 0.25 ? parmi(affilies) : null;
    const source = parmi(['Free guide', 'Free guide', 'Webinar sign-up', 'import']);
    const c = (await one<{ id: string }>(
      `insert into contacts (email, phone, first_name, last_name, fields, source, sms_status, email_status, affiliate_id, token, created_at, last_activity_at, first_touch)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12) returning id`,
      [`${prenom}.${nom}${i >= 30 ? i : ''}@example.com`.toLowerCase(), i % 3 === 0 ? `+1415555${String(100 + i).padStart(4, '0')}` : null, prenom, nom,
        JSON.stringify(i % 2 ? { goal: parmi(['Start a business', 'Grow my audience', 'Sell a course']) } : {}), source, i % 3 === 0 ? (i % 12 === 0 ? 'none' : 'opted_in') : 'none',
        i % 17 === 5 ? 'unsubscribed' : 'active', affilie, jeton(24), il_y_a(jour, i % 11), JSON.stringify({ utm_source: parmi(['youtube', 'newsletter', 'instagram']), at: il_y_a(jour) })]))!.id;
    await q(`insert into events (contact_id, type, data, at) values ($1,'contact.created',$2,$3)`, [c, JSON.stringify({ source }), il_y_a(jour, i % 11)]);
    await q(`insert into contact_tags (contact_id, tag_id, added_at) values ($1,$2,$3)`, [c, source === 'Webinar sign-up' ? tags.Webinar : tags.Lead, il_y_a(jour)]);
    if (source === 'Free guide') {
      await q(`insert into events (contact_id, type, data, at) values ($1,'form.submitted',$2,$3)`, [c, JSON.stringify({ funnel_id: guide, step_id: inscription.id, funnel: 'Price Your First Offer', step: inscription.name }), il_y_a(jour, i % 11)]);
      visiter(`guide-${i}`, jour, inscription.id, merciGuide?.id);
      await q(`insert into contact_tags (contact_id, tag_id, added_at) values ($1,$2,$3) on conflict do nothing`, [c, tags.Newsletter, il_y_a(jour)]);
    }
    contacts.push({ id: c, jour, affilie });
    if (i < 4) {
      const a = (await one<{ id: string }>(`insert into affiliates (contact_id, code, status, payout_email, created_at) values ($1,$2,$3,$4,$5) returning id`, [c, `${prenom}-${nom}`.toLowerCase(), i === 3 ? 'pending' : 'active', `${prenom}.${nom}@example.com`.toLowerCase(), il_y_a(jour)]))!.id;
      if (i < 3) { affilies.push(a); for (let k = 0; k < 20 + i * 23; k++) await q(`insert into affiliate_clicks (affiliate_id, url, visitor, at) values ($1,'/f/launch',$2,$3) on conflict do nothing`, [a, `demo-${i}-${k}`, il_y_a(Math.floor(hasard() * 60))]); }
    }
  }

  const vendre = async (c: { id: string; affilie: string | null }, lignes: { o: typeof atelier; role: string }[], jour: number) => {
    const total = lignes.reduce((s, l) => s + l.o.cents, 0);
    const duTunnel = lignes[0].o === atelier;
    const s = (await one<{ id: string }>(`insert into sales (test, contact_id, provider, currency, affiliate_id, funnel_id, status, paid_at, delivered_at, completed_at, receipt_sent_at, receipt_items, created_at) values (true,$1,'test','USD',$2,$4,'paid',$3,$3,$3,$3,$5,$3) returning id`, [c.id, c.affilie, il_y_a(jour), duTunnel ? lancement : null, lignes.length]))!.id;
    const ch = (await one<{ id: string }>(`insert into charges (sale_id, amount_cents, currency, status, kind, at, announced_at) values ($1,$2,'USD','succeeded','initial',$3,$3) returning id`, [s, total, il_y_a(jour)]))!.id;
    for (const [place, l] of lignes.entries()) {
      const item = (await one<{ id: string }>(`insert into sale_items (sale_id, price_id, offer_id, role, title, amount_cents, created_at, status, paid_at, delivered_at, position, step_id, grants) values ($1,$2,$3,$4,$5,$6,$7,'paid',$7,$7,$8,$9,(select grants from offers where id = $3)) returning id`,
        [s, l.o.prix[0], l.o.id, l.role, l.o.name, l.o.cents, il_y_a(jour), place, duTunnel ? etapes.get(l.role === 'upsell' ? 'upsell' : 'checkout') ?? null : null]))!.id;
      await q(`insert into charge_items (charge_id, sale_item_id, amount_cents) values ($1,$2,$3)`, [ch, item, l.o.cents]);
      await q(`insert into events (contact_id, type, data, at) values ($1,'offer.purchased',$2,$3)`, [c.id, JSON.stringify({ sale_id: s, offer_id: l.o.id, price_id: l.o.prix[0], role: l.role, amount_cents: l.o.cents, currency: 'USD' }), il_y_a(jour)]);
      if (l.o === club) {
        const a = (await one<{ id: string }>(`insert into subscriptions (sale_id, sale_item_id, contact_id, price_id, status, amount_cents, currency, interval, current_period_end, cancel_at, created_at) values ($1,$2,$3,$4,$5,$6,'USD','month',$7,case when $5 = 'canceling' then $7::timestamptz end,$8) returning id`,
          [s, item, c.id, club.prix[0], hasard() < 0.12 ? 'canceling' : 'active', club.cents, new Date(Date.now() + (30 - (jour % 30)) * JOUR).toISOString(), il_y_a(jour)]))!.id;
        await q(`update sale_items set subscription_id = $2 where id = $1`, [item, a]);
      }
    }
    if (duTunnel) {
      const oui = lignes.some((l) => l.role === 'upsell');
      visiter(`achat-${s}`, jour, etapes.get('sales'), etapes.get('checkout'), etapes.get('upsell'), oui ? undefined : etapes.get('downsell'), etapes.get('thankyou'));
    }
    await q(`insert into contact_tags (contact_id, tag_id) values ($1,$2) on conflict do nothing`, [c.id, tags.Customer]);
    if (c.affilie) await q(`insert into commissions (affiliate_id, sale_id, charge_id, amount_cents, original_cents, currency, available_at, created_at) values ($1,$2,$3,$4,$4,'USD',$5,$6)`, [c.affilie, s, ch, Math.round(total * 0.3), new Date(Date.now() - (jour - 30) * JOUR).toISOString(), il_y_a(jour)]);
  };
  for (const [i, c] of contacts.entries()) {
    if (i % 5 === 4 || c.jour < 1) continue;
    const jour = Math.max(0, c.jour - Math.floor(hasard() * 4));
    if (i % 4 === 0) await vendre(c, [{ o: club, role: 'main' }], jour);
    else await vendre(c, [{ o: atelier, role: 'main' }, ...(hasard() < 0.45 ? [{ o: modeles, role: 'bump' }] : []), ...(hasard() < 0.25 ? [{ o: coaching, role: 'upsell' }] : [])], jour);
  }

  // Les visiteurs qui n'ont ni acheté ni laissé leur adresse.
  for (let i = 0; i < 620; i++) visiter(`passage-${i}`, Math.floor(hasard() * 88), etapes.get('sales'), hasard() < 0.18 ? etapes.get('checkout') : undefined);
  for (let i = 0; i < 90; i++) visiter(`lecture-${i}`, Math.floor(hasard() * 88), inscription.id);

  // Ce qui est déjà parti : la séquence du guide, deux envois à la liste, une conversation par SMS.
  const ecrits: { c: string; kind: string; ref: string; sujet: string; corps: string; at: string; ouvert: boolean; clic: boolean }[] = [];
  const joignables = new Map((await q<{ id: string; email_status: string }>(`select id, email_status from contacts`)).map((x) => [x.id, x.email_status === 'active']));
  const guides = new Set((await q<{ contact_id: string }>(`select contact_id from events where type = 'form.submitted'`)).map((x) => x.contact_id));
  for (const c of contacts.filter((x) => guides.has(x.id) && joignables.get(x.id))) {
    const recus = messages.slice(0, Math.min(messages.length, 1 + c.jour));
    recus.forEach((id, k) => { const ouvert = hasard() < 0.58 - k * 0.07; ecrits.push({ c: c.id, kind: 'sequence', ref: id, sujet: SEQUENCE[k].subject, corps: SEQUENCE[k].body, at: il_y_a(c.jour - k, 1), ouvert, clic: ouvert && hasard() < 0.3 }); });
    const fini = recus.length === messages.length;
    await q(`insert into sequence_enrollments (sequence_id, contact_id, status, enrolled_at, base_at, last_sent_at, completed_at, next_at, done_steps)
             values ($1,$2,$3,$4,$5,$5,case when $3 = 'completed' then $5::timestamptz end,case when $3 = 'active' then now() + interval '1 day' end,$6::uuid[])`,
      [suite, c.id, fini ? 'completed' : 'active', il_y_a(c.jour, 1), il_y_a(c.jour - recus.length + 1, 1), recus]);
  }
  await replanifierSequence(suite);
  for (const e of ENVOIS) {
    const liste = contacts.filter((c) => c.jour > e.jour && joignables.get(c.id));
    const b = (await one<{ id: string }>(`insert into broadcasts (subject, preview, body_md, status, scheduled_at, started_at, sent_at, recipients, created_at) values ($1,$2,$3,'sent',$4,$4,$4,$5,$4) returning id`, [e.subject, e.preview, e.body, il_y_a(e.jour), liste.length]))!.id;
    for (const c of liste) { const ouvert = hasard() < 0.46; ecrits.push({ c: c.id, kind: 'broadcast', ref: b, sujet: e.subject, corps: e.body, at: il_y_a(e.jour), ouvert, clic: ouvert && hasard() < 0.22 }); }
  }
  await q(`insert into broadcasts (subject, preview, body_md, include_tags) values ('The workshop opens on Monday','Your seat and the program','Hi {{first_name|there}},\n\nDoors open on Monday at 9.',$1::uuid[])`, [[tags.Newsletter]]);
  const plus = (at: string, heures: number) => new Date(new Date(at).getTime() + heures * 3600e3).toISOString();
  for (const m of ecrits) await q(`insert into messages_out (contact_id, channel, kind, ref_id, subject, body, status, cle, sent_at, opened_at, clicked_at, created_at) values ($1,'email',$2,$3,$4,$5,'sent',$6,$7,$8,$9,$7)`,
    [m.c, m.kind, m.ref, m.sujet, m.corps, `${m.kind === 'sequence' ? 'seq' : 'broadcast'}:${m.ref}:${m.c}`, m.at, m.ouvert ? plus(m.at, 2) : null, m.clic ? plus(m.at, 2.1) : null]);
  const parSms = await q<{ id: string; phone: string }>(`select id, phone from contacts where sms_status = 'opted_in' and phone is not null order by created_at desc limit 2`);
  for (const [i, c] of parSms.entries()) {
    await q(`insert into messages_out (contact_id, channel, kind, body, status, segments, sent_at, created_at) values ($1,'sms','reply',$2,'delivered',1,$3,$3)`, [c.id, i ? 'Your seat for Thursday is confirmed. See you at 6 pm.' : 'The replay is ready in your members area.', il_y_a(i + 1, 4)]);
    await q(`insert into messages_in (contact_id, from_addr, body, read_at, at) values ($1,$2,$3,$4,$5)`, [c.id, c.phone, i ? 'Great, thank you!' : 'Thanks! Is the template in there too?', i ? il_y_a(i + 1, 2) : null, il_y_a(i + 1, 3)]);
  }
  await q(`insert into page_views (step_id, visitor, at) select * from unnest($1::uuid[], $2::text[], $3::timestamptz[])`, [vues.map((v) => v.etape), vues.map((v) => v.visiteur), vues.map((v) => v.at)]);
}
